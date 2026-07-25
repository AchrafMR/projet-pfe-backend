import { prisma } from '../config/prisma'
import { AppError } from '../utils/app-error'
import { auditService } from './audit.service'
import { envoyerEmailSoutenance } from './email.service'
import { notificationService } from './notification.service'
import type { JwtPayload } from '../types/api'

const selectionSoutenance = {
  id: true,
  projetId: true,
  dateHeure: true,
  dureeMinutes: true,
  salle: true,
  statut: true,
  dateCreation: true,
  membresJury: {
    select: {
      id: true,
      role: true,
      utilisateur: { select: { id: true, nomComplet: true, email: true, role: true } },
    },
  },
} as const

const formatDateFr = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'full',
  timeStyle: 'short',
  timeZone: 'Europe/Paris',
})

interface MembreJuryEntree {
  utilisateurId: string
  role?: string
}

/** Vérifie que les membres du jury existent et sont enseignants ou administration. */
async function validerJury(membres: MembreJuryEntree[]) {
  if (membres.length === 0) return
  const ids = [...new Set(membres.map((m) => m.utilisateurId))]
  const trouves = await prisma.user.findMany({
    where: { id: { in: ids }, estActif: true, role: { in: ['encadrant', 'administration'] } },
    select: { id: true },
  })
  if (trouves.length !== ids.length) {
    throw AppError.badRequest(
      'Le jury ne peut contenir que des enseignants ou administrateurs actifs et existants.',
    )
  }
}

/** Notifie l'étudiant et l'encadrant d'un changement sur leur soutenance. */
async function notifierParties(
  projet: {
    id: string
    titre: string
    etudiantId: string
    encadrantId: string
    etudiant: { nomComplet: string; email: string }
    encadrant: { nomComplet: string; email: string }
  },
  soutenance: { dateHeure: Date; salle: string | null },
  variante: 'planifiee' | 'modifiee' | 'annulee',
) {
  const dateFormatee = formatDateFr.format(soutenance.dateHeure)
  const contenu =
    variante === 'annulee'
      ? `La soutenance de « ${projet.titre} » a été annulée.`
      : `Soutenance de « ${projet.titre} » ${variante === 'planifiee' ? 'planifiée' : 'modifiée'} : ${dateFormatee}.`

  await notificationService.creer({
    utilisateurId: projet.etudiantId,
    type: 'soutenance_planifiee',
    contenu,
    lienCible: '/etudiant/resultats',
  })
  await notificationService.creer({
    utilisateurId: projet.encadrantId,
    type: 'soutenance_planifiee',
    contenu,
    lienCible: '/encadrant/evaluations',
  })

  for (const personne of [projet.etudiant, projet.encadrant]) {
    await envoyerEmailSoutenance({
      destinataire: personne.email,
      nomComplet: personne.nomComplet,
      projetTitre: projet.titre,
      dateHeure: dateFormatee,
      salle: soutenance.salle,
      variante,
    })
  }
}

async function projetAvecParties(projetId: string) {
  const projet = await prisma.projet.findUnique({
    where: { id: projetId },
    select: {
      id: true,
      titre: true,
      etudiantId: true,
      encadrantId: true,
      etudiant: { select: { nomComplet: true, email: true } },
      encadrant: { select: { nomComplet: true, email: true } },
    },
  })
  if (!projet) throw AppError.notFound('Projet introuvable.')
  return projet
}

export const soutenanceService = {
  /** Planifie la soutenance d'un projet (administration uniquement). Une par projet. */
  async planifier(
    utilisateur: JwtPayload,
    donnees: {
      projetId: string
      dateHeure: Date
      dureeMinutes?: number
      salle?: string
      jury: MembreJuryEntree[]
    },
  ) {
    const projet = await projetAvecParties(donnees.projetId)

    const existante = await prisma.soutenance.findUnique({ where: { projetId: donnees.projetId } })
    if (existante && existante.statut !== 'annulee') {
      throw AppError.conflict('Une soutenance est déjà planifiée pour ce projet.')
    }
    if (donnees.dateHeure.getTime() <= Date.now()) {
      throw AppError.badRequest('La date de la soutenance doit être dans le futur.')
    }
    await validerJury(donnees.jury)

    // Une soutenance annulée existante est remplacée proprement (jury en cascade).
    if (existante) {
      await prisma.soutenance.delete({ where: { id: existante.id } })
    }

    const soutenance = await prisma.soutenance.create({
      data: {
        projetId: donnees.projetId,
        dateHeure: donnees.dateHeure,
        dureeMinutes: donnees.dureeMinutes ?? 60,
        salle: donnees.salle ?? null,
        membresJury: {
          create: donnees.jury.map((m) => ({ utilisateurId: m.utilisateurId, role: m.role ?? null })),
        },
      },
      select: selectionSoutenance,
    })

    await notifierParties(projet, soutenance, 'planifiee')
    await auditService.tracer({
      utilisateurId: utilisateur.utilisateurId,
      action: 'planification_soutenance',
      typeCible: 'soutenance',
      idCible: soutenance.id,
      metadonnees: { projetId: donnees.projetId, dateHeure: soutenance.dateHeure.toISOString() },
    })

    return soutenance
  },

  /**
   * Modifie ou annule une soutenance (administration uniquement). Fournir `jury`
   * remplace intégralement le jury existant. `statut: 'annulee'` l'annule (jamais
   * de suppression physique).
   */
  async modifier(
    id: string,
    utilisateur: JwtPayload,
    donnees: {
      dateHeure?: Date
      dureeMinutes?: number
      salle?: string | null
      statut?: 'planifiee' | 'terminee' | 'annulee'
      jury?: MembreJuryEntree[]
    },
  ) {
    const soutenance = await prisma.soutenance.findUnique({ where: { id } })
    if (!soutenance) throw AppError.notFound('Soutenance introuvable.')

    const projet = await projetAvecParties(soutenance.projetId)
    const annulation = donnees.statut === 'annulee'

    if (donnees.dateHeure && donnees.dateHeure.getTime() <= Date.now() && !annulation) {
      throw AppError.badRequest('La date de la soutenance doit être dans le futur.')
    }
    if (donnees.jury) await validerJury(donnees.jury)

    const misAJour = await prisma.$transaction(async (tx) => {
      if (donnees.jury) {
        await tx.membreJury.deleteMany({ where: { soutenanceId: id } })
      }
      return tx.soutenance.update({
        where: { id },
        data: {
          ...(donnees.dateHeure && { dateHeure: donnees.dateHeure }),
          ...(donnees.dureeMinutes !== undefined && { dureeMinutes: donnees.dureeMinutes }),
          ...(donnees.salle !== undefined && { salle: donnees.salle }),
          ...(donnees.statut && { statut: donnees.statut }),
          ...(donnees.jury && {
            membresJury: {
              create: donnees.jury.map((m) => ({
                utilisateurId: m.utilisateurId,
                role: m.role ?? null,
              })),
            },
          }),
        },
        select: selectionSoutenance,
      })
    })

    await notifierParties(projet, misAJour, annulation ? 'annulee' : 'modifiee')
    await auditService.tracer({
      utilisateurId: utilisateur.utilisateurId,
      action: annulation ? 'annulation_soutenance' : 'modification_soutenance',
      typeCible: 'soutenance',
      idCible: id,
    })

    return misAJour
  },

  /**
   * Détail de la soutenance d'un projet. Accessible à l'étudiant porteur, à
   * l'encadrant assigné et à l'administration — le service tranche.
   */
  async parProjet(projetId: string, utilisateur: JwtPayload) {
    const projet = await prisma.projet.findUnique({
      where: { id: projetId },
      select: { etudiantId: true, encadrantId: true },
    })
    if (!projet) throw AppError.notFound('Projet introuvable.')

    const autorise =
      utilisateur.role === 'administration' ||
      (utilisateur.role === 'etudiant' && projet.etudiantId === utilisateur.utilisateurId) ||
      (utilisateur.role === 'encadrant' && projet.encadrantId === utilisateur.utilisateurId)
    if (!autorise) throw AppError.forbidden("Vous n'avez pas accès à cette soutenance.")

    return prisma.soutenance.findUnique({ where: { projetId }, select: selectionSoutenance })
  },

  /**
   * Calendrier des soutenances (Phase 13) — administration uniquement.
   * Ordonné par date, filtrable par année académique. Les soutenances annulées
   * sont exclues du calendrier.
   */
  async calendrier(filtres: { anneeAcademique?: string }) {
    return prisma.soutenance.findMany({
      where: {
        statut: { not: 'annulee' },
        ...(filtres.anneeAcademique && { projet: { anneeAcademique: filtres.anneeAcademique } }),
      },
      orderBy: { dateHeure: 'asc' },
      select: {
        ...selectionSoutenance,
        projet: {
          select: {
            id: true,
            titre: true,
            anneeAcademique: true,
            etudiant: { select: { nomComplet: true } },
          },
        },
      },
    })
  },

  /**
   * Détection de conflits (Phase 13) — administration uniquement.
   * Deux soutenances sont en conflit si leurs intervalles
   * `[dateHeure, dateHeure + dureeMinutes]` **se chevauchent** ET partagent la
   * **salle** ou au moins un **membre de jury**. Un test d'égalité stricte sur
   * l'heure ne suffit pas — c'est bien un chevauchement d'intervalles.
   */
  async conflits(filtres: { anneeAcademique?: string }) {
    const soutenances = await prisma.soutenance.findMany({
      where: {
        statut: 'planifiee',
        ...(filtres.anneeAcademique && { projet: { anneeAcademique: filtres.anneeAcademique } }),
      },
      orderBy: { dateHeure: 'asc' },
      select: {
        id: true,
        dateHeure: true,
        dureeMinutes: true,
        salle: true,
        membresJury: { select: { utilisateurId: true } },
        projet: { select: { titre: true, etudiant: { select: { nomComplet: true } } } },
      },
    })

    const intervalle = (s: (typeof soutenances)[number]) => {
      const debut = s.dateHeure.getTime()
      return { debut, fin: debut + s.dureeMinutes * 60_000 }
    }

    const conflits: Array<{
      raisons: string[]
      a: { id: string; projet: string; etudiant: string; dateHeure: Date; salle: string | null }
      b: { id: string; projet: string; etudiant: string; dateHeure: Date; salle: string | null }
    }> = []

    for (let i = 0; i < soutenances.length; i++) {
      for (let j = i + 1; j < soutenances.length; j++) {
        const a = soutenances[i]
        const b = soutenances[j]
        const ia = intervalle(a)
        const ib = intervalle(b)
        // Chevauchement d'intervalles (pas juste égalité d'heure).
        const seChevauchent = ia.debut < ib.fin && ib.debut < ia.fin
        if (!seChevauchent) continue

        const raisons: string[] = []
        if (a.salle && b.salle && a.salle === b.salle) raisons.push(`Salle ${a.salle}`)
        const juryA = new Set(a.membresJury.map((m) => m.utilisateurId))
        const juryPartage = b.membresJury.some((m) => juryA.has(m.utilisateurId))
        if (juryPartage) raisons.push('Membre de jury commun')
        if (raisons.length === 0) continue

        conflits.push({
          raisons,
          a: {
            id: a.id,
            projet: a.projet.titre,
            etudiant: a.projet.etudiant.nomComplet,
            dateHeure: a.dateHeure,
            salle: a.salle,
          },
          b: {
            id: b.id,
            projet: b.projet.titre,
            etudiant: b.projet.etudiant.nomComplet,
            dateHeure: b.dateHeure,
            salle: b.salle,
          },
        })
      }
    }

    return { conflits }
  },
}
