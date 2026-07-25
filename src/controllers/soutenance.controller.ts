import type { Request, Response } from 'express'
import { soutenanceService } from '../services/soutenance.service'
import { sendSuccess } from '../utils/api-response'
import { filtresCalendrierSchema } from '../types/statistiques.schemas'
import {
  modifierSoutenanceSchema,
  parametreIdSchema,
  parametreProjetIdSchema,
  planifierSoutenanceSchema,
} from '../types/soutenance.schemas'

const utilisateur = (req: Request) => req.utilisateur!

export const soutenanceController = {
  async planifier(req: Request, res: Response) {
    const donnees = planifierSoutenanceSchema.parse(req.body)
    const soutenance = await soutenanceService.planifier(utilisateur(req), donnees)
    return sendSuccess(res, { soutenance }, 201)
  },

  async modifier(req: Request, res: Response) {
    const { id } = parametreIdSchema.parse(req.params)
    const donnees = modifierSoutenanceSchema.parse(req.body)
    const soutenance = await soutenanceService.modifier(id, utilisateur(req), donnees)
    return sendSuccess(res, { soutenance })
  },

  async parProjet(req: Request, res: Response) {
    const { projetId } = parametreProjetIdSchema.parse(req.params)
    const soutenance = await soutenanceService.parProjet(projetId, utilisateur(req))
    return sendSuccess(res, { soutenance })
  },

  async calendrier(req: Request, res: Response) {
    const filtres = filtresCalendrierSchema.parse(req.query)
    const soutenances = await soutenanceService.calendrier(filtres)
    return sendSuccess(res, { soutenances })
  },

  async conflits(req: Request, res: Response) {
    const filtres = filtresCalendrierSchema.parse(req.query)
    const donnees = await soutenanceService.conflits(filtres)
    return sendSuccess(res, donnees)
  },
}
