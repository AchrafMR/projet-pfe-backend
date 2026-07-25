import { Router } from 'express'
import { projetController } from '../controllers/projet.controller'
import { verifierAuth, verifierMotDePasseAJour, verifierRole } from '../middlewares/auth.middleware'

const router = Router()

router.use(verifierAuth, verifierMotDePasseAJour)

// Déclaré avant '/:id' — sinon « moi » serait capturé comme un identifiant.
router.get('/moi', verifierRole('etudiant'), projetController.monProjet)

router.post('/', verifierRole('etudiant'), projetController.soumettre)
router.get('/', verifierRole('encadrant', 'administration'), projetController.lister)
// Autorisation fine (étudiant propriétaire / encadrant assigné / admin) gérée dans le service.
router.get('/:id', projetController.detail)
// Timeline d'avancement (Phase 9) — mêmes trois rôles, le service tranche.
router.get('/:id/avancement', projetController.avancement)
router.patch('/:id', verifierRole('etudiant'), projetController.modifier)
router.patch('/:id/statut', verifierRole('encadrant', 'administration'), projetController.definirStatut)

export default router
