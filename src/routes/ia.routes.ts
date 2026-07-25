import { Router } from 'express'
import { analyseRapportController, revueCodeController } from '../controllers/ia.controller'
import { iaController } from '../controllers/projet.controller'
import { verifierAuth, verifierMotDePasseAJour, verifierRole } from '../middlewares/auth.middleware'

const router = Router()

// Phase 3 — pré-validation d'idée (étudiant, Claude).
router.post(
  '/pre-validation/:id',
  verifierAuth,
  verifierMotDePasseAJour,
  verifierRole('etudiant'),
  iaController.declencherPreValidation,
)

// Phase 6 — revue de code & analyse de rapport (Gemini).
// Pas de `verifierRole` ici : l'autorisation « encadrant assigné uniquement »
// (déclenchement) et « encadrant assigné ou admin » (lecture) est vérifiée dans
// les services, au cas par cas selon le projet propriétaire du document.
router.use('/revue-code', verifierAuth, verifierMotDePasseAJour)
router.post('/revue-code/:documentId', revueCodeController.declencher)
router.get('/revue-code/:documentId', revueCodeController.dernier)

router.use('/analyse-rapport', verifierAuth, verifierMotDePasseAJour)
router.post('/analyse-rapport/:documentId', analyseRapportController.declencher)
router.get('/analyse-rapport/:documentId', analyseRapportController.dernier)

export default router
