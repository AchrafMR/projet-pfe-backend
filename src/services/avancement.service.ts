import type { Prisma } from '../generated/prisma/client'
import { prisma } from '../config/prisma'
import { AppError } from '../utils/app-error'
import type { JwtPayload } from '../types/api'

/**
 * Barème d'avancement (Phase 9). L'avancement est **calculé, jamais saisi**, et
 * ne dépend que d'actes métier réels (soumission, validation, dépôt, IA, note).
 *
 * Suggestion appliquée (documentée) : le pourcentage est le **maximum des étapes
 * franchies** (monotone), pas « la première étape non franchie stoppe la
 * progression ». Un stage sans livrable de code peut ainsi atteindre 85 % puis
 * 100 % — l'étape « Code déposé » est marquée **non applicable** et ne plafonne
 * jamais la progression.
 */
export interface EtapeAvancement {
  cle: string
  libelle: string
  pourcentage: number
  franchie: boolean
  /** Étape sans objet pour ce projet (ex. code pour un stage sans livrable). */
  nonApplicable?: boolean
}

export interface Avancement {
  pourcentage: number
  etapes: EtapeAvancement[]
}

interface ContexteAvancement {
  type: 'pfe' | 'stage'
  statut: 'soumis' | 'valide' | 'rejete'
  rapportDepose: boolean
  codeDepose: boolean
  analyseRapportTerminee: boolean
  revueCodeTerminee: boolean
  noteValidee: boolean
}

/** Calcule les étapes et le pourcentage à partir d'un contexte déjà agrégé. */
export function calculerAvancement(ctx: ContexteAvancement): Avancement {
  const sujetValide = ctx.statut === 'valide'
  // « Revues IA terminées » : l'analyse de rapport est terminée, et — s'il y a
  // un livrable de code — la revue de code l'est aussi.
  const iaTerminee =
    ctx.analyseRapportTerminee && (!ctx.codeDepose ? true : ctx.revueCodeTerminee)
  // Code non applicable : stage sans livrable de code déposé.
  const codeNonApplicable = ctx.type === 'stage' && !ctx.codeDepose

  const etapes: EtapeAvancement[] = [
    { cle: 'soumis', libelle: 'Sujet soumis', pourcentage: 10, franchie: true },
    { cle: 'valide', libelle: 'Sujet validé', pourcentage: 30, franchie: sujetValide },
    { cle: 'rapport', libelle: 'Rapport déposé', pourcentage: 50, franchie: ctx.rapportDepose },
    {
      cle: 'code',
      libelle: 'Code déposé',
      pourcentage: 65,
      franchie: ctx.codeDepose,
      ...(codeNonApplicable && { nonApplicable: true }),
    },
    { cle: 'ia', libelle: 'Revues IA terminées', pourcentage: 85, franchie: iaTerminee },
    { cle: 'note', libelle: 'Note validée', pourcentage: 100, franchie: ctx.noteValidee },
  ]

  const pourcentage = etapes
    .filter((e) => e.franchie)
    .reduce((max, e) => Math.max(max, e.pourcentage), 0)

  return { pourcentage, etapes }
}

const selectionContexte = {
  type: true,
  statut: true,
  etudiantId: true,
  encadrantId: true,
  documents: {
    where: { estCourante: true, type: { in: ['rapport', 'code'] as ('rapport' | 'code')[] } },
    select: {
      type: true,
      revuesCode: { orderBy: { dateCreation: 'desc' }, take: 1, select: { statut: true } },
      analysesRapport: { orderBy: { dateCreation: 'desc' }, take: 1, select: { statut: true } },
    },
  },
  note: { select: { statut: true, noteFinale: true } },
} satisfies Prisma.ProjetSelect

type ProjetContexte = {
  type: 'pfe' | 'stage'
  statut: 'soumis' | 'valide' | 'rejete'
  documents: Array<{
    type: 'rapport' | 'code' | 'presentation'
    revuesCode: Array<{ statut: string }>
    analysesRapport: Array<{ statut: string }>
  }>
  note: { statut: string } | null
}

/** Traduit un projet chargé (avec documents/analyses/note) en contexte d'avancement. */
export function contexteDepuisProjet(projet: ProjetContexte): ContexteAvancement {
  const docRapport = projet.documents.find((d) => d.type === 'rapport')
  const docCode = projet.documents.find((d) => d.type === 'code')
  return {
    type: projet.type,
    statut: projet.statut,
    rapportDepose: Boolean(docRapport),
    codeDepose: Boolean(docCode),
    analyseRapportTerminee: docRapport?.analysesRapport[0]?.statut === 'terminee',
    revueCodeTerminee: docCode?.revuesCode[0]?.statut === 'terminee',
    noteValidee: projet.note?.statut === 'validee',
  }
}

export const avancementService = {
  /** Timeline d'avancement d'un projet — étudiant porteur, encadrant assigné ou admin. */
  async parProjet(projetId: string, utilisateur: JwtPayload): Promise<Avancement> {
    const projet = await prisma.projet.findUnique({
      where: { id: projetId },
      select: selectionContexte,
    })
    if (!projet) throw AppError.notFound('Projet introuvable.')

    const autorise =
      utilisateur.role === 'administration' ||
      (utilisateur.role === 'etudiant' && projet.etudiantId === utilisateur.utilisateurId) ||
      (utilisateur.role === 'encadrant' && projet.encadrantId === utilisateur.utilisateurId)
    if (!autorise) throw AppError.forbidden("Vous n'avez pas accès à ce projet.")

    return calculerAvancement(contexteDepuisProjet(projet))
  },

  /** Réutilisable pour agréger l'avancement d'une liste de projets déjà chargés. */
  selectionContexte,
}
