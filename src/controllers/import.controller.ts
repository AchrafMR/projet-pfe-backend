import type { Request, Response } from 'express'
import { importService } from '../services/import.service'
import { AppError } from '../utils/app-error'
import { sendSuccess } from '../utils/api-response'
import { anneeAcademiqueSchema } from '../types/administration.schemas'

const auteur = (req: Request) => req.utilisateur!.utilisateurId

const ENTETES_XLSX = {
  'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const

/** Le fichier est requis et l'année académique s'applique à tout l'import. */
function lireEntree(req: Request) {
  if (!req.file) {
    throw AppError.badRequest('Aucun fichier reçu : joignez le classeur Excel rempli.')
  }
  const anneeAcademique = anneeAcademiqueSchema.parse(req.body?.anneeAcademique)
  return { fichier: req.file, anneeAcademique }
}

export const importController = {
  async modeleComptes(_req: Request, res: Response) {
    const buffer = await importService.modeleComptes()
    res.set(ENTETES_XLSX)
    res.attachment('modele-import-comptes.xlsx')
    return res.send(buffer)
  },

  async modeleAffectations(_req: Request, res: Response) {
    const buffer = await importService.modeleAffectations()
    res.set(ENTETES_XLSX)
    res.attachment('modele-import-affectations.xlsx')
    return res.send(buffer)
  },

  async importerComptes(req: Request, res: Response) {
    const { fichier, anneeAcademique } = lireEntree(req)
    const rapport = await importService.importerComptes(fichier, anneeAcademique, auteur(req))
    return sendSuccess(res, { rapport })
  },

  async importerAffectations(req: Request, res: Response) {
    const { fichier, anneeAcademique } = lireEntree(req)
    const rapport = await importService.importerAffectations(fichier, anneeAcademique, auteur(req))
    return sendSuccess(res, { rapport })
  },

  async historique(_req: Request, res: Response) {
    return sendSuccess(res, { imports: await importService.historique() })
  },
}
