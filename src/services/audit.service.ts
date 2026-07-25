import type { Prisma } from '../generated/prisma/client'
import { prisma } from '../config/prisma'

/** Actions tracées. Enum applicatif : le champ reste une chaîne en base. */
export type ActionAudit =
  | 'creation_compte'
  | 'modification_compte'
  | 'desactivation_compte'
  | 'reactivation_compte'
  | 'reinitialisation_mot_de_passe_admin'
  | 'modification_mot_de_passe_admin'
  | 'creation_filiere'
  | 'modification_filiere'
  | 'creation_classe'
  | 'modification_classe'
  | 'inscription_classe'
  | 'cloture_inscription'
  | 'creation_affectation'
  | 'reaffectation'
  | 'cloture_affectation'
  | 'import_comptes'
  | 'import_affectations'
  | 'planification_soutenance'
  | 'modification_soutenance'
  | 'annulation_soutenance'
  | 'validation_note'
  | 'rejet_note'

export type TypeCible =
  | 'utilisateur'
  | 'filiere'
  | 'classe'
  | 'inscription'
  | 'affectation'
  | 'import'
  | 'soutenance'
  | 'note'

interface EntreeAudit {
  utilisateurId: string
  action: ActionAudit
  typeCible: TypeCible
  idCible: string
  metadonnees?: Prisma.InputJsonValue
}

export const auditService = {
  /**
   * Enregistre une action sensible.
   *
   * Volontairement non bloquant : si la trace échoue, l'action métier a déjà
   * réussi et ne doit pas être annulée pour autant. On journalise l'échec.
   */
  async tracer(entree: EntreeAudit): Promise<void> {
    try {
      await prisma.journalAudit.create({ data: entree })
    } catch (erreur) {
      console.error('[audit] écriture impossible', { action: entree.action, erreur })
    }
  },

  /** Consultation du journal (administration uniquement). */
  async lister(filtres: {
    utilisateurId?: string
    typeCible?: TypeCible
    idCible?: string
    page?: number
    parPage?: number
  }) {
    const page = Math.max(1, filtres.page ?? 1)
    const parPage = Math.min(100, Math.max(1, filtres.parPage ?? 50))

    const where: Prisma.JournalAuditWhereInput = {
      ...(filtres.utilisateurId && { utilisateurId: filtres.utilisateurId }),
      ...(filtres.typeCible && { typeCible: filtres.typeCible }),
      ...(filtres.idCible && { idCible: filtres.idCible }),
    }

    const [entrees, total] = await Promise.all([
      prisma.journalAudit.findMany({
        where,
        orderBy: { dateCreation: 'desc' },
        skip: (page - 1) * parPage,
        take: parPage,
        include: {
          utilisateur: { select: { id: true, nomComplet: true, email: true, role: true } },
        },
      }),
      prisma.journalAudit.count({ where }),
    ])

    return { entrees, total, page, parPage }
  },
}
