import { Router } from 'express'
import { messageController, notificationController } from '../controllers/communication.controller'
import { verifierAuth, verifierMotDePasseAJour } from '../middlewares/auth.middleware'

// L'autorisation fine (participant de la conversation, propriétaire de la
// notification) est vérifiée dans les services : les trois rôles passent ici.

export const messagesRouter = Router()
messagesRouter.use(verifierAuth, verifierMotDePasseAJour)

// Déclaré avant '/:projetId' — sinon « non-lus » serait capturé comme un identifiant.
messagesRouter.get('/non-lus', messageController.nonLus)
messagesRouter.post('/', messageController.envoyer)
messagesRouter.get('/:projetId', messageController.historique)
messagesRouter.patch('/:id/lu', messageController.marquerLu)
messagesRouter.patch('/:projetId/tous-lus', messageController.marquerConversationLue)

export const notificationsRouter = Router()
notificationsRouter.use(verifierAuth, verifierMotDePasseAJour)

notificationsRouter.get('/moi', notificationController.lister)
notificationsRouter.patch('/toutes-lues', notificationController.marquerToutesLues)
notificationsRouter.patch('/:id/lue', notificationController.marquerLue)
