import { prisma } from '../config/prisma'
import { env } from '../config/env'
import { AppError } from '../utils/app-error'
import { auditService } from './audit.service'
import { envoyerEmailNoteValidee } from './email.service'
import { notificationService } from './notification.service'
import type { JwtPayload } from '../types/api'

const selectionNote = {
  id: true,
  projetId: true,
  noteRapport: true,
  noteSoutenance: true,
  noteCode: true,
  noteFinale: true,
  commentaireEncadrant: true,
  commentaireAdmin: true,
  statut: true,
  dateProposition: true,
  dateValidation: true,
} as const

/**
 * Composantes d'une note. `noteCode` est optionnelle : absente pour un stage
 * sans livrable de code, elle est alors renormalisée.
 */
interface ComposantesNote {
  noteRapport: number
  noteSoutenance: number
  noteCode?: number | null
}

/**
 * Moyenne pondérée **renormalisée sur les composantes présentes**, calculée
 * **exclusivement côté backend** — jamais reçue du client. Poids configurables
 * (`POIDS_NOTE_*`). Exemple sans code : rapport 0.4/0.8 + soutenance 0.4/0.8,
 * soit 50 % / 50 %. Résultat /20, arrondi à 2 décimales.
 */
export function calculerNoteFinale(composantes: ComposantesNote): number {
  const parts: Array<{ note: number; poids: number }> = [
    { note: composantes.noteRapport, poids: env.POIDS_NOTE_RAPPORT },
    { note: composantes.noteSoutenance, poids: env.POIDS_NOTE_SOUTENANCE },
  ]
  if (composantes.noteCode !== null && composantes.noteCode !== undefined) {
    parts.push({ note: composantes.noteCode, poids: env.POIDS_NOTE_CODE })
  }

  const sommePoids = parts.reduce((s, p) => s + p.poids, 0)
  const moyenne = parts.reduce((s, p) => s + (p.poids / sommePoids) * p.note, 0)
  return Math.round(moyenne * 100) / 100
}

/** Charge le projet + documents/analyses IA nécessaires aux conditions de notation. */
async function projetPourNotation(projetId: string) {
  const projet = await prisma.projet.findUnique({
    where: { id: projetId },
    select: {
      id: true,
      titre: true,
      type: true,
      statut: true,
      etudiantId: true,
      encadrantId: true,
      etudiant: { select: { id: true, nomComplet: true, email: true } },
      documents: {
        where: { estCourante: true, type: { in: ['rapport', 'code'] } },
        select: {
          type: true,
          revuesCode: { orderBy: { dateCreation: 'desc' }, take: 1, select: { statut: true } },
          analysesRapport: {
            orderBy: { dateCreation: 'desc' },
            take: 1,
            select: { statut: true },
          },
        },
      },
    },
  })
  if (!projet) throw AppError.notFound('Projet introuvable.')
  return projet
}

type ProjetNotation = Awaited<ReturnType<typeof projetPourNotation>>

/**
 * Vérifie les conditions pour proposer une note et indique si le code est
 * attendu. Règle : rapport courant + analyse de rapport `terminee` toujours
 * requis. Le code n'est exigé **que si un document `code` courant existe** —
 * sinon (stage sans livrable) `noteCode` reste null et est renormalisée.
 */
function evaluerConditions(projet: ProjetNotation): { codeAttendu: boolean } {
  if (projet.statut !== 'valide') {
    throw AppError.badRequest('Le sujet doit être validé avant de pouvoir noter le projet.')
  }

  const docRapport = projet.documents.find((d) => d.type === 'rapport')
  if (!docRapport) {
    throw AppError.badRequest('Aucun rapport (version courante) n’a été déposé pour ce projet.')
  }
  if (docRapport.analysesRapport[0]?.statut !== 'terminee') {
    throw AppError.badRequest(
      'L’analyse IA du rapport doit être terminée avant de proposer une note.',
    )
  }

  const docCode = projet.documents.find((d) => d.type === 'code')
  if (!docCode) {
    // Pas de livrable de code (typiquement un stage) : la note de code est
    // levée et sera renormalisée. Rien d'autre à vérifier.
    return { codeAttendu: false }
  }
  if (docCode.revuesCode[0]?.statut !== 'terminee') {
    throw AppError.badRequest('La revue de code IA doit être terminée avant de proposer une note.')
  }
  return { codeAttendu: true }
}

/** Masque toute valeur d'une note tant qu'elle n'est pas validée (étudiant). */
function masquerSiNonValidee(note: { projetId: string; statut: string }) {
  return {
    projetId: note.projetId,
    statut: note.statut,
    disponible: false as const,
  }
}

export const noteService = {
  /**
   * L'encadrant assigné **propose** (ou re-propose après un rejet) une note.
   * Upsert sur `projetId` unique : re-proposer met à jour la même ligne et la
   * repasse en `proposee`, en effaçant le `commentaireAdmin` de la décision
   * précédente. `noteFinale` recalculée backend.
   */
  async proposer(
    projetId: string,
    utilisateur: JwtPayload,
    donnees: {
      noteRapport: number
      noteSoutenance: number
      noteCode?: number | null
      commentaireEncadrant?: string
    },
  ) {
    const projet = await projetPourNotation(projetId)

    if (utilisateur.role !== 'encadrant' || projet.encadrantId !== utilisateur.utilisateurId) {
      throw AppError.forbidden("Seul l'encadrant assigné à ce projet peut proposer une note.")
    }

    const existante = await prisma.note.findUnique({ where: { projetId } })
    if (existante && existante.statut === 'validee') {
      throw AppError.conflict('Cette note est déjà validée et ne peut plus être modifiée.')
    }

    const { codeAttendu } = evaluerConditions(projet)

    if (codeAttendu && (donnees.noteCode === null || donnees.noteCode === undefined)) {
      throw AppError.badRequest('Une note de code est attendue : un livrable de code a été déposé.')
    }
    // Sans code attendu, on ignore toute note de code éventuellement envoyée.
    const noteCode = codeAttendu ? donnees.noteCode ?? null : null

    const noteFinale = calculerNoteFinale({
      noteRapport: donnees.noteRapport,
      noteSoutenance: donnees.noteSoutenance,
      noteCode,
    })

    const donneesCommunes = {
      noteRapport: donnees.noteRapport,
      noteSoutenance: donnees.noteSoutenance,
      noteCode,
      noteFinale,
      commentaireEncadrant: donnees.commentaireEncadrant ?? null,
      statut: 'proposee' as const,
      // Nouvelle proposition : on efface la décision admin précédente.
      commentaireAdmin: null,
      dateValidation: null,
    }

    return prisma.note.upsert({
      where: { projetId },
      create: { projetId, ...donneesCommunes },
      update: { ...donneesCommunes, dateProposition: new Date() },
      select: selectionNote,
    })
  },

  /**
   * L'administration valide la note. Elle peut **ajuster** les composantes au
   * passage (recalcul backend de `noteFinale`) et/ou joindre un commentaire.
   */
  async valider(
    noteId: string,
    utilisateur: JwtPayload,
    ajustements: {
      noteRapport?: number
      noteSoutenance?: number
      noteCode?: number | null
      commentaireAdmin?: string
    },
  ) {
    const note = await prisma.note.findUnique({
      where: { id: noteId },
      include: {
        projet: {
          select: {
            titre: true,
            etudiantId: true,
            etudiant: { select: { nomComplet: true, email: true } },
          },
        },
      },
    })
    if (!note) throw AppError.notFound('Note introuvable.')
    if (note.statut === 'validee') {
      throw AppError.conflict('Cette note est déjà validée.')
    }

    const noteRapport = ajustements.noteRapport ?? note.noteRapport
    const noteSoutenance = ajustements.noteSoutenance ?? note.noteSoutenance
    // `noteCode` : on distingue « non fourni » (garder l'existant) de « null » (retirer).
    const noteCode =
      ajustements.noteCode !== undefined ? ajustements.noteCode : note.noteCode

    if (noteRapport === null || noteSoutenance === null) {
      throw AppError.badRequest('Les notes de rapport et de soutenance sont requises.')
    }

    const noteFinale = calculerNoteFinale({ noteRapport, noteSoutenance, noteCode })

    const misAJour = await prisma.note.update({
      where: { id: noteId },
      data: {
        noteRapport,
        noteSoutenance,
        noteCode,
        noteFinale,
        commentaireAdmin: ajustements.commentaireAdmin ?? note.commentaireAdmin,
        statut: 'validee',
        dateValidation: new Date(),
      },
      select: selectionNote,
    })

    await notificationService.creer({
      utilisateurId: note.projet.etudiantId,
      type: 'note_validee',
      contenu: `Vos résultats pour « ${note.projet.titre} » sont disponibles.`,
      lienCible: '/etudiant/resultats',
    })
    await envoyerEmailNoteValidee({
      destinataire: note.projet.etudiant.email,
      nomComplet: note.projet.etudiant.nomComplet,
      projetTitre: note.projet.titre,
      noteFinale: misAJour.noteFinale,
    })
    await auditService.tracer({
      utilisateurId: utilisateur.utilisateurId,
      action: 'validation_note',
      typeCible: 'note',
      idCible: noteId,
      metadonnees: { noteFinale: misAJour.noteFinale },
    })

    return misAJour
  },

  /**
   * L'administration renvoie la note à l'encadrant pour correction. Le
   * `commentaireAdmin` est obligatoire : `rejetee` doit être distinct et motivé.
   */
  async rejeter(noteId: string, utilisateur: JwtPayload, commentaireAdmin: string) {
    const note = await prisma.note.findUnique({
      where: { id: noteId },
      include: { projet: { select: { titre: true, encadrantId: true } } },
    })
    if (!note) throw AppError.notFound('Note introuvable.')
    if (note.statut === 'validee') {
      throw AppError.conflict('Une note validée ne peut plus être rejetée.')
    }

    const misAJour = await prisma.note.update({
      where: { id: noteId },
      data: { statut: 'rejetee', commentaireAdmin, dateValidation: null },
      select: selectionNote,
    })

    await notificationService.creer({
      utilisateurId: note.projet.encadrantId,
      type: 'note_rejetee',
      contenu: `La note proposée pour « ${note.projet.titre} » a été renvoyée pour correction.`,
      lienCible: '/encadrant/evaluations',
    })
    await auditService.tracer({
      utilisateurId: utilisateur.utilisateurId,
      action: 'rejet_note',
      typeCible: 'note',
      idCible: noteId,
      metadonnees: { commentaireAdmin },
    })

    return misAJour
  },

  /**
   * Lecture d'une note. L'étudiant ne reçoit **aucune valeur** tant que la note
   * n'est pas `validee` — seulement `{ projetId, statut, disponible: false }`.
   * L'encadrant assigné et l'administration voient toujours le détail complet.
   */
  async parProjet(projetId: string, utilisateur: JwtPayload) {
    const projet = await prisma.projet.findUnique({
      where: { id: projetId },
      select: { etudiantId: true, encadrantId: true },
    })
    if (!projet) throw AppError.notFound('Projet introuvable.')

    const estEtudiant =
      utilisateur.role === 'etudiant' && projet.etudiantId === utilisateur.utilisateurId
    const estEncadrant =
      utilisateur.role === 'encadrant' && projet.encadrantId === utilisateur.utilisateurId
    const estAdmin = utilisateur.role === 'administration'

    if (!estEtudiant && !estEncadrant && !estAdmin) {
      throw AppError.forbidden("Vous n'avez pas accès à la note de ce projet.")
    }

    const note = await prisma.note.findUnique({ where: { projetId }, select: selectionNote })
    if (!note) return null

    // Confidentialité : l'étudiant ne voit rien tant que ce n'est pas validé.
    if (estEtudiant && note.statut !== 'validee') {
      return masquerSiNonValidee(note)
    }
    return note
  },
}
