import { prisma } from '../config/prisma'
import { AppError } from '../utils/app-error'
import { auditService } from './audit.service'

export const inscriptionService = {
  async lister(filtres: { etudiantId?: string; classeId?: string; inclureHistorique?: boolean }) {
    return prisma.inscription.findMany({
      where: {
        ...(filtres.etudiantId && { etudiantId: filtres.etudiantId }),
        ...(filtres.classeId && { classeId: filtres.classeId }),
        ...(filtres.inclureHistorique ? {} : { estActive: true }),
      },
      orderBy: [{ estActive: 'desc' }, { anneeAcademique: 'desc' }],
      include: {
        etudiant: { select: { id: true, nomComplet: true, email: true, estActif: true } },
        classe: {
          select: {
            id: true,
            nom: true,
            anneeAcademique: true,
            filiere: { select: { id: true, nom: true } },
          },
        },
      },
    })
  },

  /**
   * Inscrit un étudiant dans une classe.
   *
   * Règle métier : au plus une inscription active par étudiant. Inscrire dans
   * une nouvelle classe clôture automatiquement l'inscription précédente, qui
   * reste en historique (jamais supprimée).
   */
  async creer(donnees: { etudiantId: string; classeId: string }, auteurId: string) {
    const [etudiant, classe] = await Promise.all([
      prisma.user.findUnique({ where: { id: donnees.etudiantId } }),
      prisma.classe.findUnique({ where: { id: donnees.classeId } }),
    ])

    if (!etudiant) throw AppError.notFound('Étudiant introuvable.')
    if (etudiant.role !== 'etudiant') {
      throw AppError.badRequest('Seul un compte étudiant peut être inscrit dans une classe.')
    }
    if (!etudiant.estActif) {
      throw AppError.badRequest('Ce compte est désactivé : réactivez-le avant de l’inscrire.')
    }
    if (!classe) throw AppError.notFound('Classe introuvable.')
    if (!classe.estActive) {
      throw AppError.badRequest('Cette classe est archivée.')
    }

    // Déjà inscrit dans cette même classe : pas d'erreur, mais rien à faire.
    const inscriptionActive = await prisma.inscription.findFirst({
      where: { etudiantId: donnees.etudiantId, estActive: true },
    })
    if (inscriptionActive?.classeId === donnees.classeId) {
      throw AppError.conflict('Cet étudiant est déjà inscrit dans cette classe.')
    }

    // L'unicité (etudiantId, anneeAcademique) interdit deux inscriptions la
    // même année, même clôturées : on réutilise l'enregistrement existant.
    const memeAnnee = await prisma.inscription.findUnique({
      where: {
        etudiantId_anneeAcademique: {
          etudiantId: donnees.etudiantId,
          anneeAcademique: classe.anneeAcademique,
        },
      },
    })

    const inscription = await prisma.$transaction(async (tx) => {
      if (inscriptionActive) {
        await tx.inscription.update({
          where: { id: inscriptionActive.id },
          data: { estActive: false },
        })
      }

      if (memeAnnee) {
        return tx.inscription.update({
          where: { id: memeAnnee.id },
          data: { classeId: donnees.classeId, estActive: true },
          include: { classe: { include: { filiere: { select: { id: true, nom: true } } } } },
        })
      }

      return tx.inscription.create({
        data: {
          etudiantId: donnees.etudiantId,
          classeId: donnees.classeId,
          anneeAcademique: classe.anneeAcademique,
        },
        include: { classe: { include: { filiere: { select: { id: true, nom: true } } } } },
      })
    })

    await auditService.tracer({
      utilisateurId: auteurId,
      action: 'inscription_classe',
      typeCible: 'inscription',
      idCible: inscription.id,
      metadonnees: {
        etudiantId: donnees.etudiantId,
        classeId: donnees.classeId,
        anneeAcademique: classe.anneeAcademique,
        ...(inscriptionActive && { inscriptionPrecedenteCloturee: inscriptionActive.id }),
      },
    })

    return inscription
  },

  /** Clôture une inscription : elle bascule en historique, sans suppression. */
  async cloturer(id: string, auteurId: string) {
    const inscription = await prisma.inscription.findUnique({ where: { id } })
    if (!inscription) throw AppError.notFound('Inscription introuvable.')
    if (!inscription.estActive) {
      throw AppError.conflict('Cette inscription est déjà clôturée.')
    }

    const misAJour = await prisma.inscription.update({
      where: { id },
      data: { estActive: false },
    })

    await auditService.tracer({
      utilisateurId: auteurId,
      action: 'cloture_inscription',
      typeCible: 'inscription',
      idCible: id,
      metadonnees: { etudiantId: inscription.etudiantId, classeId: inscription.classeId },
    })

    return misAJour
  },
}
