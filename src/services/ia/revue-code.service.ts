import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import AdmZip from 'adm-zip'
import { SchemaType, type ResponseSchema } from '@google/generative-ai'
import { dossierDocuments } from '../../config/stockage'
import { prisma } from '../../config/prisma'
import { AppError } from '../../utils/app-error'
import { appellerLLM } from './llmClient'
import type { JwtPayload } from '../../types/api'

const execFileAsync = promisify(execFile)

// --- Limites de récupération de la source ------------------------------------
const TAILLE_MAX_CLONE_OCTETS = 200 * 1024 * 1024 // 200 Mo
const TIMEOUT_CLONE_MS = 60_000
/** Au-delà, on tronque : ~300k caractères ≈ 75k tokens, très loin sous la fenêtre de 1 M. */
const MAX_CARACTERES_CODE = 300_000
const TAILLE_MAX_FICHIER = 512 * 1024 // 512 Ko par fichier source

// --- Filtrage ----------------------------------------------------------------
const DOSSIERS_EXCLUS = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', '.next', '.nuxt', 'vendor',
  'coverage', '.cache', '__pycache__', '.venv', 'venv', 'target', 'bin', 'obj',
])
const FICHIERS_EXCLUS = new Set([
  'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'composer.lock',
  'poetry.lock', 'cargo.lock', 'gemfile.lock',
])
const EXTENSIONS_CODE = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte',
  '.py', '.java', '.kt', '.go', '.rb', '.php', '.cs', '.cpp', '.cc', '.c', '.h', '.hpp',
  '.rs', '.swift', '.scala', '.dart', '.sql', '.sh', '.html', '.css', '.scss', '.sass',
  '.json', '.yaml', '.yml', '.md', '.env.example',
])

interface SourcePreparee {
  dossier: string
  nettoyer: () => Promise<void>
}

const selectionRevue = {
  id: true,
  documentId: true,
  declenchePar: true,
  modeleUtilise: true,
  statut: true,
  scoreQualite: true,
  problemesSecurite: true,
  feedbackBonnesPratiques: true,
  messageErreur: true,
  dateCreation: true,
} as const

/**
 * Autorisation stricte : **seul l'encadrant assigné** au projet propriétaire du
 * document peut déclencher. Ni l'étudiant, ni un autre encadrant, ni l'admin.
 * Renvoie le document + son projet si l'accès est accordé.
 */
async function documentPourDeclenchement(documentId: string, utilisateur: JwtPayload) {
  const document = await prisma.document.findUnique({
    where: { id: documentId },
    include: { projet: { select: { id: true, etudiantId: true, encadrantId: true } } },
  })
  if (!document) throw AppError.notFound('Document introuvable.')

  if (utilisateur.role !== 'encadrant' || document.projet.encadrantId !== utilisateur.utilisateurId) {
    throw AppError.forbidden("Seul l'encadrant assigné à ce projet peut lancer cette analyse.")
  }
  return document
}

/** Accès en lecture : encadrant assigné **ou** administration (supervision). */
async function documentPourLecture(documentId: string, utilisateur: JwtPayload) {
  const document = await prisma.document.findUnique({
    where: { id: documentId },
    include: { projet: { select: { encadrantId: true } } },
  })
  if (!document) throw AppError.notFound('Document introuvable.')

  const autorise =
    utilisateur.role === 'administration' ||
    (utilisateur.role === 'encadrant' && document.projet.encadrantId === utilisateur.utilisateurId)
  if (!autorise) {
    throw AppError.forbidden("Vous n'avez pas accès à cette analyse.")
  }
  return document
}

/** Prépare le code source dans un dossier temporaire isolé, toujours nettoyable. */
async function preparerSource(document: {
  urlFichier: string | null
  urlRepoGit: string | null
}): Promise<SourcePreparee> {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'pfe-revue-'))
  const nettoyer = () => fs.rm(base, { recursive: true, force: true }).catch(() => {})

  try {
    if (document.urlFichier) {
      const zipPath = path.join(dossierDocuments, document.urlFichier)
      // Le .zip stocké n'est jamais supprimé : on l'extrait dans `base`.
      const zip = new AdmZip(zipPath)
      zip.extractAllTo(base, /* overwrite */ true)
    } else if (document.urlRepoGit) {
      await execFileAsync(
        'git',
        ['clone', '--depth', '1', '--no-single-branch', document.urlRepoGit, base],
        {
          timeout: TIMEOUT_CLONE_MS,
          windowsHide: true,
          // Jamais de prompt interactif (identifiants) : un repo privé/inexistant
          // doit échouer immédiatement, pas bloquer le worker.
          env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' },
        },
      )
      const taille = await tailleDossier(base)
      if (taille > TAILLE_MAX_CLONE_OCTETS) {
        throw new Error('Le dépôt dépasse la taille maximale autorisée (200 Mo).')
      }
    } else {
      throw new Error('Le document ne référence ni archive ni dépôt Git.')
    }
    return { dossier: base, nettoyer }
  } catch (erreur) {
    await nettoyer()
    // Messages destinés au `messageErreur` en base : clairs et actionnables.
    if (erreur instanceof Error && /timed out|ETIMEDOUT/i.test(erreur.message)) {
      throw new Error('Le clonage du dépôt a dépassé le délai de 60 secondes.')
    }
    if (erreur instanceof Error && /not found|repository|authenticate|fatal/i.test(erreur.message)) {
      throw new Error('Dépôt Git inaccessible ou invalide (URL, droits ou dépôt privé).')
    }
    throw erreur instanceof Error ? erreur : new Error('Préparation de la source impossible.')
  }
}

/** Taille récursive d'un dossier, en octets. */
async function tailleDossier(dossier: string): Promise<number> {
  let total = 0
  const entrees = await fs.readdir(dossier, { withFileTypes: true })
  for (const entree of entrees) {
    const chemin = path.join(dossier, entree.name)
    if (entree.isDirectory()) {
      total += await tailleDossier(chemin)
    } else if (entree.isFile()) {
      total += (await fs.stat(chemin)).size
    }
    if (total > TAILLE_MAX_CLONE_OCTETS) return total // court-circuit
  }
  return total
}

/**
 * Concatène les fichiers source pertinents, préfixés de leur chemin relatif.
 * Ignore dossiers exclus, fichiers de lock, binaires et fichiers trop lourds.
 * Tronque au-delà de `MAX_CARACTERES_CODE` (le marqueur est visible par l'IA).
 */
async function collecterCode(racine: string): Promise<{ contenu: string; nbFichiers: number; tronque: boolean }> {
  const morceaux: string[] = []
  let taille = 0
  let nbFichiers = 0
  let tronque = false

  async function parcourir(dossier: string): Promise<void> {
    if (tronque) return
    const entrees = await fs.readdir(dossier, { withFileTypes: true })
    for (const entree of entrees) {
      if (tronque) return
      if (entree.isDirectory()) {
        if (DOSSIERS_EXCLUS.has(entree.name)) continue
        await parcourir(path.join(dossier, entree.name))
        continue
      }
      if (!entree.isFile()) continue
      if (FICHIERS_EXCLUS.has(entree.name.toLowerCase())) continue

      const ext = path.extname(entree.name).toLowerCase()
      if (!EXTENSIONS_CODE.has(ext)) continue

      const chemin = path.join(dossier, entree.name)
      const stat = await fs.stat(chemin)
      if (stat.size > TAILLE_MAX_FICHIER) continue

      const relatif = path.relative(racine, chemin).replace(/\\/g, '/')
      const texte = await fs.readFile(chemin, 'utf8').catch(() => '')
      if (!texte.trim()) continue

      const bloc = `\n// ===== ${relatif} =====\n${texte}\n`
      if (taille + bloc.length > MAX_CARACTERES_CODE) {
        morceaux.push('\n// [Analyse tronquée : projet volumineux, seule une partie du code a été soumise.]\n')
        tronque = true
        return
      }
      morceaux.push(bloc)
      taille += bloc.length
      nbFichiers++
    }
  }

  await parcourir(racine)
  return { contenu: morceaux.join(''), nbFichiers, tronque }
}

// --- Prompt & schéma ---------------------------------------------------------

const SYSTEME = `Tu es un relecteur de code senior qui évalue le livrable de code d'un projet de fin d'études.
Ton analyse est un outil de travail destiné à l'encadrant, jamais à l'étudiant.
Évalue objectivement : qualité générale, structure et architecture, failles de sécurité potentielles, respect des bonnes pratiques.
Reste factuel et constructif. Réponds uniquement avec l'objet JSON demandé, en français.`

const SCHEMA: ResponseSchema = {
  type: SchemaType.OBJECT,
  properties: {
    scoreQualite: { type: SchemaType.INTEGER, description: 'Score global de qualité de 0 à 100.' },
    problemesSecurite: {
      type: SchemaType.ARRAY,
      description: 'Problèmes de sécurité détectés (vide si aucun).',
      items: {
        type: SchemaType.OBJECT,
        properties: {
          gravite: { type: SchemaType.STRING, description: 'faible, moyenne ou elevee.' },
          description: { type: SchemaType.STRING },
          fichier: { type: SchemaType.STRING, description: 'Chemin concerné si identifiable.' },
        },
        required: ['gravite', 'description'],
      },
    },
    feedbackBonnesPratiques: {
      type: SchemaType.STRING,
      description: 'Retour détaillé et lisible sur la qualité, la structure et les bonnes pratiques.',
    },
  },
  required: ['scoreQualite', 'problemesSecurite', 'feedbackBonnesPratiques'],
}

interface ReponseRevue {
  scoreQualite: number
  problemesSecurite: { gravite: string; description: string; fichier?: string }[]
  feedbackBonnesPratiques: string
}

// --- Service -----------------------------------------------------------------

export const revueCodeService = {
  /**
   * Déclenche une revue de code. Crée la ligne `en_attente` puis traite en
   * arrière-plan : le clonage ou l'analyse LLM peuvent durer, on ne bloque pas
   * la requête HTTP. Le résultat (terminee / echouee) est écrit à la fin.
   */
  async declencher(documentId: string, utilisateur: JwtPayload) {
    const document = await documentPourDeclenchement(documentId, utilisateur)

    if (document.type !== 'code') {
      throw AppError.badRequest('Ce document n’est pas un livrable de code.')
    }
    if (!document.estCourante) {
      throw AppError.badRequest('Seule la version courante du code peut être analysée.')
    }

    // Anti double-déclenchement : une seule analyse en cours par document.
    const enCours = await prisma.revueCode.findFirst({
      where: { documentId, statut: 'en_attente' },
    })
    if (enCours) {
      throw AppError.conflict('Une revue de code est déjà en cours pour ce document.')
    }

    const revue = await prisma.revueCode.create({
      data: { documentId, declenchePar: utilisateur.utilisateurId, statut: 'en_attente' },
      select: selectionRevue,
    })

    // Traitement détaché : ne jamais laisser une erreur remonter non gérée.
    void traiterRevue(revue.id, {
      urlFichier: document.urlFichier,
      urlRepoGit: document.urlRepoGit,
    })

    return revue
  },

  /** Résultat le plus récent pour un document (encadrant assigné / admin). */
  async dernier(documentId: string, utilisateur: JwtPayload) {
    await documentPourLecture(documentId, utilisateur)
    return prisma.revueCode.findFirst({
      where: { documentId },
      orderBy: { dateCreation: 'desc' },
      select: selectionRevue,
    })
  },
}

/**
 * Prépare la source, lance l'analyse, écrit le résultat. **Ne lève jamais** :
 * tout échec est consigné en `echouee` avec un message clair. Le dossier
 * temporaire est nettoyé dans tous les cas (succès comme échec).
 */
async function traiterRevue(
  revueId: string,
  document: { urlFichier: string | null; urlRepoGit: string | null },
): Promise<void> {
  let source: SourcePreparee | null = null
  try {
    source = await preparerSource(document)
    const { contenu, nbFichiers, tronque } = await collecterCode(source.dossier)

    if (nbFichiers === 0) {
      throw new Error('Aucun fichier de code exploitable trouvé dans le livrable.')
    }

    const prompt = `Analyse le code source suivant (${nbFichiers} fichier(s)${tronque ? ', extrait tronqué' : ''}).\n${contenu}`
    const resultat = await appellerLLM<ReponseRevue>({ prompt, systeme: SYSTEME, schema: SCHEMA })

    await prisma.revueCode.update({
      where: { id: revueId },
      data: {
        statut: 'terminee',
        modeleUtilise: resultat.modeleUtilise,
        scoreQualite: resultat.donnees.scoreQualite,
        problemesSecurite: resultat.donnees.problemesSecurite,
        feedbackBonnesPratiques: resultat.donnees.feedbackBonnesPratiques,
        reponseBruteIA: resultat.brut,
      },
    })
  } catch (erreur) {
    const message = erreur instanceof Error ? erreur.message : 'Échec inattendu de la revue de code.'
    await prisma.revueCode
      .update({ where: { id: revueId }, data: { statut: 'echouee', messageErreur: message } })
      .catch((e) => console.error('[revue-code] écriture du statut echouee impossible', e))
  } finally {
    await source?.nettoyer()
  }
}
