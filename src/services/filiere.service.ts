import { prisma } from '../config/prisma'
import { AppError } from '../utils/app-error'
import { auditService } from './audit.service'

interface DonneesFiliere {
  nom: string
  description?: string | null
}

export const filiereService = {
  /** Liste des filières. `inclureArchivees` réservé aux écrans d'administration. */
  async lister(options: { inclureArchivees?: boolean } = {}) {
    return prisma.filiere.findMany({
      where: options.inclureArchivees ? {} : { estActive: true },
      orderBy: { nom: 'asc' },
      include: { _count: { select: { classes: true } } },
    })
  },

  async parId(id: string) {
    const filiere = await prisma.filiere.findUnique({
      where: { id },
      include: { _count: { select: { classes: true } } },
    })
    if (!filiere) throw AppError.notFound('Filière introuvable.')
    return filiere
  },

  async creer(donnees: DonneesFiliere, auteurId: string) {
    const existante = await prisma.filiere.findUnique({ where: { nom: donnees.nom } })
    if (existante) {
      throw AppError.conflict(`La filière « ${donnees.nom} » existe déjà.`)
    }

    const filiere = await prisma.filiere.create({
      data: { nom: donnees.nom, description: donnees.description ?? null },
    })

    await auditService.tracer({
      utilisateurId: auteurId,
      action: 'creation_filiere',
      typeCible: 'filiere',
      idCible: filiere.id,
      metadonnees: { nom: filiere.nom },
    })

    return filiere
  },

  /** Modification et archivage passent par la même route (PATCH partiel). */
  async modifier(
    id: string,
    donnees: Partial<DonneesFiliere> & { estActive?: boolean },
    auteurId: string,
  ) {
    const filiere = await prisma.filiere.findUnique({ where: { id } })
    if (!filiere) throw AppError.notFound('Filière introuvable.')

    if (donnees.nom && donnees.nom !== filiere.nom) {
      const collision = await prisma.filiere.findUnique({ where: { nom: donnees.nom } })
      if (collision) throw AppError.conflict(`La filière « ${donnees.nom} » existe déjà.`)
    }

    // Archiver une filière qui porte encore des classes actives laisserait des
    // étudiants rattachés à une filière invisible : on refuse explicitement.
    if (donnees.estActive === false && filiere.estActive) {
      const classesActives = await prisma.classe.count({
        where: { filiereId: id, estActive: true },
      })
      if (classesActives > 0) {
        throw AppError.conflict(
          `Cette filière porte encore ${classesActives} classe(s) active(s). Archivez-les d'abord.`,
        )
      }
    }

    const misAJour = await prisma.filiere.update({ where: { id }, data: donnees })

    await auditService.tracer({
      utilisateurId: auteurId,
      action: 'modification_filiere',
      typeCible: 'filiere',
      idCible: id,
      metadonnees: { avant: { nom: filiere.nom, estActive: filiere.estActive }, apres: donnees },
    })

    return misAJour
  },
}
