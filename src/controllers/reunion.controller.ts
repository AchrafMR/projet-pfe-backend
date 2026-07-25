import type { Request, Response } from 'express'
import { reunionService } from '../services/reunion.service'
import { sendSuccess } from '../utils/api-response'
import {
  creerReunionSchema,
  parametreIdSchema,
  parametreProjetIdSchema,
} from '../types/reunion.schemas'

const utilisateur = (req: Request) => req.utilisateur!

export const reunionController = {
  async creer(req: Request, res: Response) {
    const donnees = creerReunionSchema.parse(req.body)
    const reunion = await reunionService.creer(utilisateur(req), donnees)
    return sendSuccess(res, { reunion }, 201)
  },

  async lister(req: Request, res: Response) {
    const { projetId } = parametreProjetIdSchema.parse(req.params)
    return sendSuccess(res, await reunionService.lister(projetId, utilisateur(req)))
  },

  async annuler(req: Request, res: Response) {
    const { id } = parametreIdSchema.parse(req.params)
    const reunion = await reunionService.annuler(id, utilisateur(req))
    return sendSuccess(res, { reunion })
  },
}
