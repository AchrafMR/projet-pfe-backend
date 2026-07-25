import { Router } from 'express'
import { soutenanceController } from '../controllers/soutenance.controller'
import { verifierAuth, verifierMotDePasseAJour, verifierRole } from '../middlewares/auth.middleware'

const router = Router()

router.use(verifierAuth, verifierMotDePasseAJour)

// Calendrier & conflits (Phase 13) — administration uniquement. Déclarés AVANT
// '/:projetId' pour que « calendrier » / « conflits » ne soient pas pris pour un id.
router.get('/calendrier', verifierRole('administration'), soutenanceController.calendrier)
router.get('/conflits', verifierRole('administration'), soutenanceController.conflits)

// Seule l'administration planifie et modifie / annule.
router.post('/', verifierRole('administration'), soutenanceController.planifier)
router.patch('/:id', verifierRole('administration'), soutenanceController.modifier)

// Lecture : étudiant porteur, encadrant assigné, admin — le service tranche.
router.get('/:projetId', soutenanceController.parProjet)

export default router
