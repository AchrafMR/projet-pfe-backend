import { Router } from 'express'
import { statistiquesController } from '../controllers/statistiques.controller'
import { verifierAuth, verifierMotDePasseAJour, verifierRole } from '../middlewares/auth.middleware'

const router = Router()

router.use(verifierAuth, verifierMotDePasseAJour)

// Tableau de bord — les trois rôles ; le service scope les données par rôle
// (un encadrant n'atteint jamais les statistiques globales).
router.get('/tableau-de-bord', statistiquesController.tableauDeBord)

// Archives par année académique (Phase 13) — administration uniquement.
router.get('/archives', verifierRole('administration'), statistiquesController.archives)

export default router
