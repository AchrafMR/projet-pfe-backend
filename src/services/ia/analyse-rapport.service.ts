import path from 'node:path'
import fs from 'node:fs/promises'
import { PDFParse } from 'pdf-parse'
import { SchemaType, type ResponseSchema } from '@google/generative-ai'
import { dossierDocuments } from '../../config/stockage'
import { prisma } from '../../config/prisma'
import { AppError } from '../../utils/app-error'
import { appellerLLM } from './llmClient'
import type { JwtPayload } from '../../types/api'

/**
 * Sections attendues d'un rapport — **configurable, pas figée**. Ajustable ici
 * sans toucher au reste du service ; le LLM reçoit cette liste dans le prompt.
 */
const SECTIONS_ATTENDUES = [
  'introduction',
  'contexte',
  'méthodologie',
  'résultats',
  'conclusion',
]

/** Au-delà, on tronque le texte extrait — un rapport PFE tient très largement. */
const MAX_CARACTERES_RAPPORT = 200_000
/** En-deçà de texte réellement extrait, on bascule sur la lecture native du PDF (vision). */
const SEUIL_TEXTE_EXPLOITABLE = 400
/** Limite d'envoi inline à Gemini (base64) — au-delà, on refuse proprement. */
const TAILLE_MAX_PDF_INLINE = 18 * 1024 * 1024

const selectionAnalyse = {
  id: true,
  documentId: true,
  declenchePar: true,
  modeleUtilise: true,
  statut: true,
  sectionsManquantes: true,
  scoreClarte: true,
  scoreGlobal: true,
  resumeIA: true,
  messageErreur: true,
  dateCreation: true,
} as const

async function documentPourDeclenchement(documentId: string, utilisateur: JwtPayload) {
  const document = await prisma.document.findUnique({
    where: { id: documentId },
    include: { projet: { select: { encadrantId: true } } },
  })
  if (!document) throw AppError.notFound('Document introuvable.')

  if (utilisateur.role !== 'encadrant' || document.projet.encadrantId !== utilisateur.utilisateurId) {
    throw AppError.forbidden("Seul l'encadrant assigné à ce projet peut lancer cette analyse.")
  }
  return document
}

async function documentPourLecture(documentId: string, utilisateur: JwtPayload) {
  const document = await prisma.document.findUnique({
    where: { id: documentId },
    include: { projet: { select: { encadrantId: true } } },
  })
  if (!document) throw AppError.notFound('Document introuvable.')

  const autorise =
    utilisateur.role === 'administration' ||
    (utilisateur.role === 'encadrant' && document.projet.encadrantId === utilisateur.utilisateurId)
  if (!autorise) throw AppError.forbidden("Vous n'avez pas accès à cette analyse.")
  return document
}

// --- Prompt & schéma ---------------------------------------------------------

const SYSTEME = `Tu es un évaluateur académique qui analyse un rapport de projet de fin d'études.
Ton analyse est un outil de travail destiné à l'encadrant, jamais à l'étudiant.
Vérifie la présence des sections attendues, évalue la clarté rédactionnelle et la cohérence globale.
Reste factuel et constructif. Réponds uniquement avec l'objet JSON demandé, en français.`

const SCHEMA: ResponseSchema = {
  type: SchemaType.OBJECT,
  properties: {
    sectionsManquantes: {
      type: SchemaType.ARRAY,
      description: 'Sections attendues absentes du rapport (vide si toutes présentes).',
      items: { type: SchemaType.STRING },
    },
    scoreClarte: { type: SchemaType.INTEGER, description: 'Clarté rédactionnelle, 0 à 100.' },
    scoreGlobal: { type: SchemaType.INTEGER, description: 'Note globale de feedback, 0 à 100.' },
    resumeIA: { type: SchemaType.STRING, description: 'Résumé synthétique de l’évaluation.' },
  },
  required: ['sectionsManquantes', 'scoreClarte', 'scoreGlobal', 'resumeIA'],
}

interface ReponseAnalyse {
  sectionsManquantes: string[]
  scoreClarte: number
  scoreGlobal: number
  resumeIA: string
}

// --- Service -----------------------------------------------------------------

export const analyseRapportService = {
  async declencher(documentId: string, utilisateur: JwtPayload) {
    const document = await documentPourDeclenchement(documentId, utilisateur)

    if (document.type !== 'rapport') {
      throw AppError.badRequest('Ce document n’est pas un rapport.')
    }
    if (!document.estCourante) {
      throw AppError.badRequest('Seule la version courante du rapport peut être analysée.')
    }
    if (!document.urlFichier) {
      throw AppError.badRequest('Ce rapport n’a pas de fichier analysable.')
    }
    if (path.extname(document.urlFichier).toLowerCase() !== '.pdf') {
      throw AppError.badRequest("L'analyse IA ne prend en charge que les rapports au format PDF.")
    }

    const enCours = await prisma.analyseRapport.findFirst({
      where: { documentId, statut: 'en_attente' },
    })
    if (enCours) {
      throw AppError.conflict('Une analyse est déjà en cours pour ce rapport.')
    }

    const analyse = await prisma.analyseRapport.create({
      data: { documentId, declenchePar: utilisateur.utilisateurId, statut: 'en_attente' },
      select: selectionAnalyse,
    })

    void traiterAnalyse(analyse.id, document.urlFichier)

    return analyse
  },

  async dernier(documentId: string, utilisateur: JwtPayload) {
    await documentPourLecture(documentId, utilisateur)
    return prisma.analyseRapport.findFirst({
      where: { documentId },
      orderBy: { dateCreation: 'desc' },
      select: selectionAnalyse,
    })
  },
}

/** Retire les séparateurs de page « -- 3 of 11 -- » ajoutés par l'extracteur. */
function nettoyerTexteExtrait(texte: string): string {
  return texte.replace(/--\s*\d+\s+of\s+\d+\s*--/gi, ' ').replace(/\s+/g, ' ').trim()
}

/**
 * Analyse le rapport et écrit le résultat. **Ne lève jamais.**
 *
 * Deux chemins :
 * - **PDF texte** → extraction `pdf-parse` puis envoi du texte (rapide, économe) ;
 * - **PDF scanné / images** (texte extrait trop court) → envoi du PDF **nativement**
 *   à Gemini, qui le lit en vision. C'est la raison d'être du choix de Gemini
 *   (« support natif des PDF ») — un rapport « Print to PDF » sans police reste
 *   analysable. Seul un PDF trop volumineux pour l'envoi inline échoue proprement.
 */
async function traiterAnalyse(analyseId: string, urlFichier: string): Promise<void> {
  try {
    const cheminPdf = path.join(dossierDocuments, urlFichier)

    const octets = await fs.readFile(cheminPdf).catch(() => {
      throw new Error('Le fichier du rapport est introuvable sur le serveur.')
    })

    let texte = ''
    try {
      const parseur = new PDFParse({ data: new Uint8Array(octets) })
      const resultat = await parseur.getText()
      texte = nettoyerTexteExtrait(resultat.text ?? '')
    } catch {
      texte = '' // extraction impossible → on tentera la lecture native
    }

    const consigne = `Sections attendues : ${SECTIONS_ATTENDUES.join(', ')}.
Indique les sections manquantes, un score de clarté (0-100), un score global (0-100) et un résumé.`

    let resultat
    if (texte.length >= SEUIL_TEXTE_EXPLOITABLE) {
      // Chemin texte.
      const prompt = `${consigne}

--- DÉBUT DU RAPPORT ---
${texte.slice(0, MAX_CARACTERES_RAPPORT)}
--- FIN DU RAPPORT ---`
      resultat = await appellerLLM<ReponseAnalyse>({ prompt, systeme: SYSTEME, schema: SCHEMA })
    } else {
      // Chemin vision : le PDF n'a pas de couche texte exploitable (scanné /
      // imprimé en image). On l'envoie tel quel à Gemini.
      if (octets.length > TAILLE_MAX_PDF_INLINE) {
        throw new Error(
          'Rapport sans texte extractible et trop volumineux pour l’analyse image (max ~18 Mo). Fournissez un PDF avec texte.',
        )
      }
      const prompt = `${consigne}
Le rapport est fourni en pièce jointe (PDF). Lis-le directement, y compris s'il s'agit d'images ou d'un document scanné.`
      resultat = await appellerLLM<ReponseAnalyse>({
        prompt,
        systeme: SYSTEME,
        schema: SCHEMA,
        fichiers: [{ mimeType: 'application/pdf', donneesBase64: octets.toString('base64') }],
      })
    }

    await prisma.analyseRapport.update({
      where: { id: analyseId },
      data: {
        statut: 'terminee',
        modeleUtilise: resultat.modeleUtilise,
        sectionsManquantes: resultat.donnees.sectionsManquantes,
        scoreClarte: resultat.donnees.scoreClarte,
        scoreGlobal: resultat.donnees.scoreGlobal,
        resumeIA: resultat.donnees.resumeIA,
      },
    })
  } catch (erreur) {
    const message = erreur instanceof Error ? erreur.message : 'Échec inattendu de l’analyse de rapport.'
    await prisma.analyseRapport
      .update({ where: { id: analyseId }, data: { statut: 'echouee', messageErreur: message } })
      .catch((e) => console.error('[analyse-rapport] écriture du statut echouee impossible', e))
  }
}
