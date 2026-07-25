import { prisma } from '../config/prisma'
import { AppError } from '../utils/app-error'
import { auditService } from './audit.service'

const selectionPersonne = { id: true, nomComplet: true, email: true, estActif: true } as const

export const affectationService = {
  async lister(filtres: {
    etudiantId?: string
    encadrantId?: string
    anneeAcademique?: string
    inclureHistorique?: boolean
  }) {
    return prisma.affectation.findMany({
      where: {
        ...(filtres.etudiantId && { etudiantId: filtres.etudiantId }),
        ...(filtres.encadrantId && { encadrantId: filtres.encadrantId }),
        ...(filtres.anneeAcademique && { anneeAcademique: filtres.anneeAcademique }),
        ...(filtres.inclureHistorique ? {} : { estActive: true }),
      },
      orderBy: [{ estActive: 'desc' }, { anneeAcademique: 'desc' }],
      include: {
        etudiant: {
          select: {
            ...selectionPersonne,
            inscriptions: {
              where: { estActive: true },
              take: 1,
              select: {
                classe: {
                  select: { id: true, nom: true, filiere: { select: { id: true, nom: true } } },
                },
              },
            },
          },
        },
        encadrant: { select: selectionPersonne },
      },
    })
  },

  /**
   * Affecte un étudiant à un encadrant pour une année académique.
   *
   * Règle métier : au plus une affectation active par étudiant. Une nouvelle
   * affectation clôture automatiquement la précédente (réaffectation), qui
   * reste en historique.
   *
   * `affectations` est la source de vérité ; `projets.encadrantId` en est une
   * dénormalisation volontaire (perf + trace de qui a réellement encadré ce
   * projet). Toute réaffectation doit donc propager vers le projet de
   * l'étudiant pour cette même année — voir docs/logique-metier.md.
   */
  async creer(
    donnees: { etudiantId: string; encadrantId: string; anneeAcademique: string },
    auteurId: string,
  ) {
    const [etudiant, encadrant] = await Promise.all([
      prisma.user.findUnique({ where: { id: donnees.etudiantId } }),
      prisma.user.findUnique({ where: { id: donnees.encadrantId } }),
    ])

    if (!etudiant) throw AppError.notFound('Étudiant introuvable.')
    if (etudiant.role !== 'etudiant') {
      throw AppError.badRequest('La personne encadrée doit avoir le rôle étudiant.')
    }
    if (!etudiant.estActif) {
      throw AppError.badRequest('Ce compte étudiant est désactivé.')
    }

    if (!encadrant) throw AppError.notFound('Encadrant introuvable.')
    if (encadrant.role !== 'encadrant') {
      throw AppError.badRequest('La personne encadrante doit avoir le rôle encadrant.')
    }
    if (!encadrant.estActif) {
      throw AppError.badRequest('Ce compte encadrant est désactivé.')
    }

    const affectationActive = await prisma.affectation.findFirst({
      where: { etudiantId: donnees.etudiantId, estActive: true },
    })

    if (affectationActive?.encadrantId === donnees.encadrantId) {
      throw AppError.conflict('Cet étudiant est déjà affecté à cet encadrant.')
    }

    // L'unicité (etudiantId, anneeAcademique) interdit deux affectations la
    // même année : on réutilise l'enregistrement plutôt que d'en créer un second.
    const memeAnnee = await prisma.affectation.findUnique({
      where: {
        etudiantId_anneeAcademique: {
          etudiantId: donnees.etudiantId,
          anneeAcademique: donnees.anneeAcademique,
        },
      },
    })

    const affectation = await prisma.$transaction(async (tx) => {
      if (affectationActive) {
        await tx.affectation.update({
          where: { id: affectationActive.id },
          data: { estActive: false },
        })
      }

      // Propage vers le projet de l'étudiant pour cette même année, s'il existe.
      // `updateMany` ne trouve simplement rien à faire si aucun projet n'existe encore.
      await tx.projet.updateMany({
        where: { etudiantId: donnees.etudiantId, anneeAcademique: donnees.anneeAcademique },
        data: { encadrantId: donnees.encadrantId },
      })

      if (memeAnnee) {
        return tx.affectation.update({
          where: { id: memeAnnee.id },
          data: { encadrantId: donnees.encadrantId, estActive: true },
          include: { etudiant: { select: selectionPersonne }, encadrant: { select: selectionPersonne } },
        })
      }

      return tx.affectation.create({
        data: donnees,
        include: { etudiant: { select: selectionPersonne }, encadrant: { select: selectionPersonne } },
      })
    })

    const estReaffectation = Boolean(affectationActive)

    await auditService.tracer({
      utilisateurId: auteurId,
      action: estReaffectation ? 'reaffectation' : 'creation_affectation',
      typeCible: 'affectation',
      idCible: affectation.id,
      metadonnees: {
        etudiantId: donnees.etudiantId,
        encadrantId: donnees.encadrantId,
        anneeAcademique: donnees.anneeAcademique,
        ...(affectationActive && { encadrantPrecedent: affectationActive.encadrantId }),
      },
    })

    return affectation
  },

  /** Clôture une affectation : bascule en historique, sans suppression. */
  async cloturer(id: string, auteurId: string) {
    const affectation = await prisma.affectation.findUnique({ where: { id } })
    if (!affectation) throw AppError.notFound('Affectation introuvable.')
    if (!affectation.estActive) {
      throw AppError.conflict('Cette affectation est déjà clôturée.')
    }

    const misAJour = await prisma.affectation.update({
      where: { id },
      data: { estActive: false },
    })

    await auditService.tracer({
      utilisateurId: auteurId,
      action: 'cloture_affectation',
      typeCible: 'affectation',
      idCible: id,
      metadonnees: {
        etudiantId: affectation.etudiantId,
        encadrantId: affectation.encadrantId,
      },
    })

    return misAJour
  },
}
