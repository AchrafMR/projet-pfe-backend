import type { Request, Response } from 'express'
import { messageService } from '../services/message.service'
import { notificationService } from '../services/notification.service'
import { sendSuccess } from '../utils/api-response'
import {
  envoyerMessageSchema,
  parametreIdSchema,
  parametreProjetIdSchema,
} from '../types/communication.schemas'

/** `verifierAuth` garantit la présence de req.utilisateur sur ces routes. */
const utilisateur = (req: Request) => req.utilisateur!

export const messageController = {
  async envoyer(req: Request, res: Response) {
    const donnees = envoyerMessageSchema.parse(req.body)
    const message = await messageService.envoyer(utilisateur(req), donnees)
    return sendSuccess(res, { message }, 201)
  },

  async historique(req: Request, res: Response) {
    const { projetId } = parametreProjetIdSchema.parse(req.params)
    const messages = await messageService.historique(projetId, utilisateur(req))
    return sendSuccess(res, { messages })
  },

  async marquerLu(req: Request, res: Response) {
    const { id } = parametreIdSchema.parse(req.params)
    const message = await messageService.marquerLu(id, utilisateur(req))
    return sendSuccess(res, { message })
  },

  async marquerConversationLue(req: Request, res: Response) {
    const { projetId } = parametreProjetIdSchema.parse(req.params)
    await messageService.marquerConversationLue(projetId, utilisateur(req))
    return sendSuccess(res, { message: 'Conversation marquée comme lue.' })
  },

  async nonLus(req: Request, res: Response) {
    return sendSuccess(res, await messageService.nonLus(utilisateur(req).utilisateurId))
  },
}

export const notificationController = {
  async lister(req: Request, res: Response) {
    return sendSuccess(res, await notificationService.lister(utilisateur(req).utilisateurId))
  },

  async marquerLue(req: Request, res: Response) {
    const { id } = parametreIdSchema.parse(req.params)
    const notification = await notificationService.marquerLue(id, utilisateur(req).utilisateurId)
    return sendSuccess(res, { notification })
  },

  async marquerToutesLues(req: Request, res: Response) {
    await notificationService.marquerToutesLues(utilisateur(req).utilisateurId)
    return sendSuccess(res, { message: 'Toutes les notifications sont marquées comme lues.' })
  },
}
