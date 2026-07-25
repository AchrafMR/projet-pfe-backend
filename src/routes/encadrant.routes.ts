import { Router } from 'express'
import { encadrantController } from '../controllers/encadrant.controller'
import { verifierAuth, verifierMotDePasseAJour, verifierRole } from '../middlewares/auth.middleware'

const router = Router()

router.use(verifierAuth, verifierMotDePasseAJour, verifierRole('encadrant'))

// Vue « Mes étudiants » — scopée aux affectations actives de l'encadrant.
router.get('/mes-etudiants', encadrantController.mesEtudiants)

export default router
