import { Router } from 'express'
import { reunionController } from '../controllers/reunion.controller'
import { verifierAuth, verifierMotDePasseAJour } from '../middlewares/auth.middleware'

const router = Router()

router.use(verifierAuth, verifierMotDePasseAJour)

// Les trois rôles passent : le service tranche (étudiant porteur et encadrant
// assigné agissent, l'administration lit seulement).
router.post('/', reunionController.creer)
router.get('/:projetId', reunionController.lister)
router.patch('/:id/annuler', reunionController.annuler)

export default router
