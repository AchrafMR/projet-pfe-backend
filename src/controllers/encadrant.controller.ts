import type { Request, Response } from 'express'
import { encadrantService } from '../services/encadrant.service'
import { sendSuccess } from '../utils/api-response'

const utilisateur = (req: Request) => req.utilisateur!

export const encadrantController = {
  async mesEtudiants(req: Request, res: Response) {
    const etudiants = await encadrantService.mesEtudiants(utilisateur(req))
    return sendSuccess(res, { etudiants })
  },
}
