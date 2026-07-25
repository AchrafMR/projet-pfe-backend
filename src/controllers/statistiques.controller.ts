import type { Request, Response } from 'express'
import { statistiquesService } from '../services/statistiques.service'
import { sendSuccess } from '../utils/api-response'
import { filtresStatsSchema } from '../types/statistiques.schemas'

const utilisateur = (req: Request) => req.utilisateur!

export const statistiquesController = {
  async tableauDeBord(req: Request, res: Response) {
    const filtres = filtresStatsSchema.parse(req.query)
    const donnees = await statistiquesService.tableauDeBord(utilisateur(req), filtres)
    return sendSuccess(res, donnees)
  },

  async archives(_req: Request, res: Response) {
    const donnees = await statistiquesService.archives()
    return sendSuccess(res, donnees)
  },
}
