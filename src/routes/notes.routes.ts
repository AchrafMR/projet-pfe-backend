import { Router } from 'express'
import { noteController } from '../controllers/note.controller'
import { verifierAuth, verifierMotDePasseAJour, verifierRole } from '../middlewares/auth.middleware'

const router = Router()

router.use(verifierAuth, verifierMotDePasseAJour)

// L'encadrant assigné propose (le service vérifie l'affectation).
router.post('/:projetId', verifierRole('encadrant'), noteController.proposer)

// L'administration valide ou renvoie pour correction.
router.patch('/:id/valider', verifierRole('administration'), noteController.valider)
router.patch('/:id/rejeter', verifierRole('administration'), noteController.rejeter)

// Export PDF du rapport d'évaluation (Phase 13) — déclaré avant '/:projetId'.
// L'autorisation et la confidentialité IA sont tranchées dans le service.
router.get('/:projetId/export-pdf', noteController.exporterPdf)

// Lecture : les trois rôles passent, le service masque tant que ce n'est pas validé.
router.get('/:projetId', noteController.parProjet)

export default router
