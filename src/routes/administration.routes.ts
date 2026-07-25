import { Router } from 'express'
import {
  affectationController,
  auditController,
  classeController,
  filiereController,
  inscriptionController,
  utilisateurController,
} from '../controllers/administration.controller'
import { verifierAuth, verifierMotDePasseAJour, verifierRole } from '../middlewares/auth.middleware'

/**
 * Routes d'administration.
 *
 * Toutes exigent le rôle `administration` — c'est le seul contrôle qui fait foi.
 * `verifierMotDePasseAJour` bloque en plus les comptes encore sur mot de passe
 * temporaire.
 */
function routeurAdmin() {
  const router = Router()
  router.use(verifierAuth, verifierMotDePasseAJour, verifierRole('administration'))
  return router
}

// --- /api/filieres -----------------------------------------------------------
export const filieresRouter = routeurAdmin()
filieresRouter.get('/', filiereController.lister)
filieresRouter.post('/', filiereController.creer)
filieresRouter.patch('/:id', filiereController.modifier)

// --- /api/classes ------------------------------------------------------------
export const classesRouter = routeurAdmin()
classesRouter.get('/', classeController.lister)
classesRouter.post('/', classeController.creer)
classesRouter.patch('/:id', classeController.modifier)

// --- /api/inscriptions -------------------------------------------------------
export const inscriptionsRouter = routeurAdmin()
inscriptionsRouter.get('/', inscriptionController.lister)
inscriptionsRouter.post('/', inscriptionController.creer)
inscriptionsRouter.patch('/:id/cloturer', inscriptionController.cloturer)

// --- /api/affectations -------------------------------------------------------
export const affectationsRouter = routeurAdmin()
affectationsRouter.get('/', affectationController.lister)
affectationsRouter.post('/', affectationController.creer)
affectationsRouter.patch('/:id/cloturer', affectationController.cloturer)

// --- /api/journal-audit ------------------------------------------------------
export const journalAuditRouter = routeurAdmin()
journalAuditRouter.get('/', auditController.lister)

// --- /api/utilisateurs (partie administration) -------------------------------
export const utilisateursAdminRouter = routeurAdmin()
utilisateursAdminRouter.get('/', utilisateurController.lister)
utilisateursAdminRouter.post('/', utilisateurController.creer)
utilisateursAdminRouter.get('/:id', utilisateurController.detail)
utilisateursAdminRouter.patch('/:id', utilisateurController.modifier)
utilisateursAdminRouter.patch('/:id/activation', utilisateurController.definirActivation)
utilisateursAdminRouter.post('/:id/reinitialiser-mot-de-passe', utilisateurController.reinitialiserMotDePasse)
utilisateursAdminRouter.patch('/:id/mot-de-passe', utilisateurController.definirMotDePasse)
