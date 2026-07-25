import { Router } from 'express'
import { authController } from '../controllers/auth.controller'
import { verifierAuth } from '../middlewares/auth.middleware'
import { utilisateursAdminRouter } from './administration.routes'

const router = Router()

// Profil courant : accessible dès l'authentification, avant même le changement
// de mot de passe obligatoire (le frontend en a besoin pour router l'utilisateur).
// Déclaré AVANT le routeur admin : sinon « moi » serait capturé par `/:id`.
router.get('/moi', verifierAuth, authController.profil)

// Gestion des comptes — réservée à l'administration (Phase 2).
router.use('/', utilisateursAdminRouter)

export default router
