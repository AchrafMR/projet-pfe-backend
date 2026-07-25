import { Router } from 'express'
import { authController } from '../controllers/auth.controller'
import { verifierAuth } from '../middlewares/auth.middleware'
import { authLimiter } from '../middlewares/rate-limiter'

const router = Router()

// Routes publiques — limiteur strict : ce sont les cibles d'attaque évidentes.
router.post('/connexion', authLimiter, authController.connexion)
router.post('/rafraichir', authController.rafraichir)
router.post('/deconnexion', authController.deconnexion)
router.post('/mot-de-passe-oublie', authLimiter, authController.motDePasseOublie)
router.post('/reinitialiser-mot-de-passe', authLimiter, authController.reinitialiserMotDePasse)

// Route protégée : accessible même si `doitChangerMotDePasse` est true,
// puisque c'est précisément celle qui permet de régulariser la situation.
router.post('/changer-mot-de-passe', verifierAuth, authController.changerMotDePasse)

export default router
