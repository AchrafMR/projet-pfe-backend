import type { Request, Response } from 'express'
import { noteService } from '../services/note.service'
import { pdfEvaluationService } from '../services/pdf-evaluation.service'
import { sendSuccess } from '../utils/api-response'
import {
  parametreIdSchema,
  parametreProjetIdSchema,
  proposerNoteSchema,
  rejeterNoteSchema,
  validerNoteSchema,
} from '../types/note.schemas'

const utilisateur = (req: Request) => req.utilisateur!

export const noteController = {
  async proposer(req: Request, res: Response) {
    const { projetId } = parametreProjetIdSchema.parse(req.params)
    const donnees = proposerNoteSchema.parse(req.body)
    const note = await noteService.proposer(projetId, utilisateur(req), donnees)
    return sendSuccess(res, { note }, 201)
  },

  async valider(req: Request, res: Response) {
    const { id } = parametreIdSchema.parse(req.params)
    const donnees = validerNoteSchema.parse(req.body)
    const note = await noteService.valider(id, utilisateur(req), donnees)
    return sendSuccess(res, { note })
  },

  async rejeter(req: Request, res: Response) {
    const { id } = parametreIdSchema.parse(req.params)
    const { commentaireAdmin } = rejeterNoteSchema.parse(req.body)
    const note = await noteService.rejeter(id, utilisateur(req), commentaireAdmin)
    return sendSuccess(res, { note })
  },

  async parProjet(req: Request, res: Response) {
    const { projetId } = parametreProjetIdSchema.parse(req.params)
    const note = await noteService.parProjet(projetId, utilisateur(req))
    return sendSuccess(res, { note })
  },

  async exporterPdf(req: Request, res: Response) {
    const { projetId } = parametreProjetIdSchema.parse(req.params)
    const { buffer, nomFichier } = await pdfEvaluationService.generer(projetId, utilisateur(req))
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `attachment; filename="${nomFichier}"`)
    return res.send(buffer)
  },
}
