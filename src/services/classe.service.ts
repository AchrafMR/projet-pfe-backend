import type { Prisma } from '../generated/prisma/client'
import { prisma } from '../config/prisma'
import { AppError } from '../utils/app-error'
import { auditService } from './audit.service'

interface DonneesClasse {
  filiereId: string
  nom: string
  anneeAcademique: string
}

export const classeService = {
  async lister(filtres: {
    filiereId?: string
    anneeAcademique?: string
    inclureArchivees?: boolean
  }) {
    const where: Prisma.ClasseWhereInput = {
      ...(filtres.filiereId && { filiereId: filtres.filiereId }),
      ...(filtres.anneeAcademique && { anneeAcademique: filtres.anneeAcademique }),
      ...(filtres.inclureArchivees ? {} : { estActive: true }),
    }

    return prisma.classe.findMany({
      where,
      orderBy: [{ anneeAcademique: 'desc' }, { nom: 'asc' }],
      include: {
        filiere: { select: { id: true, nom: true } },
        // Effectif = inscriptions actives uniquement.
        _count: { select: { inscriptions: { where: { estActive: true } } } },
      },
    })
  },

  async parId(id: string) {
    const classe = await prisma.classe.findUnique({
      where: { id },
      include: {
        filiere: { select: { id: true, nom: true } },
        _count: { select: { inscriptions: { where: { estActive: true } } } },
      },
    })
    if (!classe) throw AppError.notFound('Classe introuvable.')
    return classe
  },

  async creer(donnees: DonneesClasse, auteurId: string) {
    const filiere = await prisma.filiere.findUnique({ where: { id: donnees.filiereId } })
    if (!filiere) throw AppError.notFound('Filière introuvable.')
    if (!filiere.estActive) {
      throw AppError.badRequest('Impossible de créer une classe dans une filière archivée.')
    }

    const existante = await prisma.classe.findUnique({
      where: {
        filiereId_nom_anneeAcademique: {
          filiereId: donnees.filiereId,
          nom: donnees.nom,
          anneeAcademique: donnees.anneeAcademique,
        },
      },
    })
    if (existante) {
      throw AppError.conflict(
        `La classe « ${donnees.nom} » existe déjà pour ${filiere.nom} en ${donnees.anneeAcademique}.`,
      )
    }

    const classe = await prisma.classe.create({
      data: donnees,
      include: { filiere: { select: { id: true, nom: true } } },
    })

    await auditService.tracer({
      utilisateurId: auteurId,
      action: 'creation_classe',
      typeCible: 'classe',
      idCible: classe.id,
      metadonnees: { nom: classe.nom, anneeAcademique: classe.anneeAcademique },
    })

    return classe
  },

  async modifier(
    id: string,
    donnees: Partial<Omit<DonneesClasse, 'filiereId'>> & { estActive?: boolean },
    auteurId: string,
  ) {
    const classe = await prisma.classe.findUnique({ where: { id } })
    if (!classe) throw AppError.notFound('Classe introuvable.')

    // Archiver une classe qui porte encore des inscriptions actives ferait
    // disparaître des étudiants des listes : on clôture d'abord.
    if (donnees.estActive === false && classe.estActive) {
      const inscriptionsActives = await prisma.inscription.count({
        where: { classeId: id, estActive: true },
      })
      if (inscriptionsActives > 0) {
        throw AppError.conflict(
          `Cette classe compte encore ${inscriptionsActives} étudiant(s) inscrit(s). Clôturez leurs inscriptions d'abord.`,
        )
      }
    }

    if (donnees.nom || donnees.anneeAcademique) {
      const collision = await prisma.classe.findUnique({
        where: {
          filiereId_nom_anneeAcademique: {
            filiereId: classe.filiereId,
            nom: donnees.nom ?? classe.nom,
            anneeAcademique: donnees.anneeAcademique ?? classe.anneeAcademique,
          },
        },
      })
      if (collision && collision.id !== id) {
        throw AppError.conflict('Une classe identique existe déjà pour cette filière et cette année.')
      }
    }

    const misAJour = await prisma.classe.update({
      where: { id },
      data: donnees,
      include: { filiere: { select: { id: true, nom: true } } },
    })

    await auditService.tracer({
      utilisateurId: auteurId,
      action: 'modification_classe',
      typeCible: 'classe',
      idCible: id,
      metadonnees: { avant: { nom: classe.nom, estActive: classe.estActive }, apres: donnees },
    })

    return misAJour
  },
}
