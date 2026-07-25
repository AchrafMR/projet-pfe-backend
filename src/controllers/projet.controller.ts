import type { Request, Response } from 'express'
import { avancementService } from '../services/avancement.service'
import { preValidationService } from '../services/ia/pre-validation.service'
import { projetService } from '../services/projet.service'
import { sendSuccess } from '../utils/api-response'
import {
  definirStatutProjetSchema,
  filtresProjetsSchema,
  idParamSchema,
  projetSchema,
} from '../types/projet.schemas'

/** `verifierAuth` garantit la présence de req.utilisateur sur ces routes. */
const utilisateur = (req: Request) => req.utilisateur!

export const projetController = {
  async soumettre(req: Request, res: Response) {
    const donnees = projetSchema.parse(req.body)
    const projet = await projetService.soumettre(utilisateur(req).utilisateurId, donnees)
    return sendSuccess(res, { projet }, 201)
  },

  async monProjet(req: Request, res: Response) {
    const projet = await projetService.monProjet(utilisateur(req).utilisateurId)
    return sendSuccess(res, { projet })
  },

  async modifier(req: Request, res: Response) {
    const { id } = idParamSchema.parse(req.params)
    const donnees = projetSchema.parse(req.body)
    const projet = await projetService.modifier(id, utilisateur(req).utilisateurId, donnees)
    return sendSuccess(res, { projet })
  },

  async lister(req: Request, res: Response) {
    const filtres = filtresProjetsSchema.parse(req.query)
    const projets = await projetService.lister(utilisateur(req), filtres)
    return sendSuccess(res, { projets })
  },

  async detail(req: Request, res: Response) {
    const { id } = idParamSchema.parse(req.params)
    const projet = await projetService.parId(id, utilisateur(req))
    return sendSuccess(res, { projet })
  },

  async definirStatut(req: Request, res: Response) {
    const { id } = idParamSchema.parse(req.params)
    const donnees = definirStatutProjetSchema.parse(req.body)
    const projet = await projetService.definirStatut(id, utilisateur(req), donnees)
    return sendSuccess(res, { projet })
  },

  async avancement(req: Request, res: Response) {
    const { id } = idParamSchema.parse(req.params)
    const avancement = await avancementService.parProjet(id, utilisateur(req))
    return sendSuccess(res, { avancement })
  },
}

export const iaController = {
  async declencherPreValidation(req: Request, res: Response) {
    const { id } = idParamSchema.parse(req.params)
    await preValidationService.redeclencher(id, utilisateur(req).utilisateurId)
    return sendSuccess(res, { message: 'Nouvelle analyse de faisabilité lancée.' })
  },
}
