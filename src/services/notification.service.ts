import type { TypeNotification } from '../generated/prisma/client'
import { prisma } from '../config/prisma'
import { AppError } from '../utils/app-error'
import { emettreVersUtilisateur } from '../sockets'

const selectionNotification = {
  id: true,
  type: true,
  contenu: true,
  lienCible: true,
  estLue: true,
  dateCreation: true,
} as const

export const notificationService = {
  /**
   * Crée une notification et la pousse en temps réel dans la room de
   * l'utilisateur. Ne lève jamais : comme l'audit, une notification perdue
   * est journalisée en console mais ne fait pas échouer l'action métier.
   */
  async creer(donnees: {
    utilisateurId: string
    type: TypeNotification
    contenu: string
    lienCible?: string
  }): Promise<void> {
    try {
      const notification = await prisma.notification.create({
        data: donnees,
        select: selectionNotification,
      })
      emettreVersUtilisateur(donnees.utilisateurId, 'notification:nouvelle', notification)
    } catch (erreur) {
      console.error('[notification:échec]', donnees.type, erreur)
    }
  },

  /** Les notifications de l'utilisateur connecté, plus récentes d'abord. */
  async lister(utilisateurId: string) {
    const [notifications, nonLues] = await Promise.all([
      prisma.notification.findMany({
        where: { utilisateurId },
        orderBy: { dateCreation: 'desc' },
        take: 50,
        select: selectionNotification,
      }),
      prisma.notification.count({ where: { utilisateurId, estLue: false } }),
    ])
    return { notifications, nonLues }
  },

  /** Marque une notification comme lue — la sienne uniquement. */
  async marquerLue(id: string, utilisateurId: string) {
    const notification = await prisma.notification.findUnique({ where: { id } })
    if (!notification) throw AppError.notFound('Notification introuvable.')
    if (notification.utilisateurId !== utilisateurId) {
      throw AppError.forbidden("Cette notification n'est pas la vôtre.")
    }

    return prisma.notification.update({
      where: { id },
      data: { estLue: true },
      select: selectionNotification,
    })
  },

  /** Marque toutes les notifications de l'utilisateur comme lues. */
  async marquerToutesLues(utilisateurId: string) {
    await prisma.notification.updateMany({
      where: { utilisateurId, estLue: false },
      data: { estLue: true },
    })
  },
}
