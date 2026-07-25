import { Router } from 'express'
import { uploadExcel } from '../config/stockage'
import { importController } from '../controllers/import.controller'
import { verifierAuth, verifierMotDePasseAJour, verifierRole } from '../middlewares/auth.middleware'

const router = Router()

// L'import en masse est une opération d'administration exclusivement.
router.use(verifierAuth, verifierMotDePasseAJour, verifierRole('administration'))

router.get('/modele-comptes', importController.modeleComptes)
router.get('/modele-affectations', importController.modeleAffectations)
router.get('/historique', importController.historique)

router.post('/comptes', uploadExcel, importController.importerComptes)
router.post('/affectations', uploadExcel, importController.importerAffectations)

export default router
