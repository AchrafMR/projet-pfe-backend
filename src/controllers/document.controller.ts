import fs from 'node:fs/promises'
import path from 'node:path'
import type { Request, Response } from 'express'
import { dossierDocuments } from '../config/stockage'
import { documentService } from '../services/document.service'
import { AppError } from '../utils/app-error'
import { sendSuccess } from '../utils/api-response'
import {
  filtresDocumentsSchema,
  parametreIdDocumentSchema,
  parametreProjetIdSchema,
  soumettreDocumentSchema,
} from '../types/document.schemas'

const auteur = (req: Request) => req.utilisateur!.utilisateurId

export const documentController = {
  async soumettre(req: Request, res: Response) {
    const donnees = soumettreDocumentSchema.parse(req.body)
    const fichier = req.file
      ? { filename: req.file.filename, originalname: req.file.originalname, size: req.file.size }
      : undefined

    const document = await documentService.soumettre(auteur(req), donnees, fichier)
    return sendSuccess(res, { document }, 201)
  },

  async lister(req: Request, res: Response) {
    const { projetId } = parametreProjetIdSchema.parse(req.params)
    const filtres = filtresDocumentsSchema.parse(req.query)
    const documents = await documentService.lister(projetId, req.utilisateur!, filtres)
    return sendSuccess(res, { documents })
  },

  async telecharger(req: Request, res: Response) {
    const { id } = parametreIdDocumentSchema.parse(req.params)
    const document = await documentService.parIdAvecAutorisation(id, req.utilisateur!)

    if (!document.urlFichier) {
      throw AppError.badRequest("Ce document n'a pas de fichier : consultez le lien du dépôt Git.")
    }

    const cheminAbsolu = path.join(dossierDocuments, document.urlFichier)
    try {
      await fs.access(cheminAbsolu)
    } catch {
      throw AppError.notFound('Le fichier est introuvable sur le serveur.')
    }

    return res.download(cheminAbsolu, document.nomFichier ?? document.urlFichier)
  },
}
