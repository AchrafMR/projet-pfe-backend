import { Router } from 'express'
import { uploadDocument } from '../config/stockage'
import { documentController } from '../controllers/document.controller'
import { verifierAuth, verifierMotDePasseAJour, verifierRole } from '../middlewares/auth.middleware'

const router = Router()

router.use(verifierAuth, verifierMotDePasseAJour)

router.post('/', verifierRole('etudiant'), uploadDocument, documentController.soumettre)
// Autorisation fine (étudiant propriétaire / encadrant assigné / admin) gérée dans le service.
router.get('/:projetId', documentController.lister)
router.get('/:id/telecharger', documentController.telecharger)

export default router
