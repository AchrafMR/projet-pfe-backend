import type { Request, Response } from 'express'
import { z } from 'zod'
import { analyseRapportService } from '../services/ia/analyse-rapport.service'
import { revueCodeService } from '../services/ia/revue-code.service'
import { sendSuccess } from '../utils/api-response'

const utilisateur = (req: Request) => req.utilisateur!

const documentIdSchema = z.object({ documentId: z.string().uuid('Identifiant de document invalide.') })

export const revueCodeController = {
  async declencher(req: Request, res: Response) {
    const { documentId } = documentIdSchema.parse(req.params)
    const revue = await revueCodeService.declencher(documentId, utilisateur(req))
    // 202 : l'analyse est acceptée et traitée en arrière-plan.
    return sendSuccess(res, { revue }, 202)
  },

  async dernier(req: Request, res: Response) {
    const { documentId } = documentIdSchema.parse(req.params)
    const revue = await revueCodeService.dernier(documentId, utilisateur(req))
    return sendSuccess(res, { revue })
  },
}

export const analyseRapportController = {
  async declencher(req: Request, res: Response) {
    const { documentId } = documentIdSchema.parse(req.params)
    const analyse = await analyseRapportService.declencher(documentId, utilisateur(req))
    return sendSuccess(res, { analyse }, 202)
  },

  async dernier(req: Request, res: Response) {
    const { documentId } = documentIdSchema.parse(req.params)
    const analyse = await analyseRapportService.dernier(documentId, utilisateur(req))
    return sendSuccess(res, { analyse })
  },
}
