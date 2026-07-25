import { Router } from 'express'
import {
  affectationsRouter,
  classesRouter,
  filieresRouter,
  inscriptionsRouter,
  journalAuditRouter,
} from './administration.routes'
import authRoutes from './auth.routes'
import { messagesRouter, notificationsRouter } from './communication.routes'
import documentsRoutes from './documents.routes'
import encadrantRoutes from './encadrant.routes'
import healthRoutes from './health.routes'
import iaRoutes from './ia.routes'
import importRoutes from './import.routes'
import notesRoutes from './notes.routes'
import projetsRoutes from './projets.routes'
import reunionsRoutes from './reunions.routes'
import soutenancesRoutes from './soutenances.routes'
import statistiquesRoutes from './statistiques.routes'
import utilisateursRoutes from './utilisateurs.routes'

const router = Router()

router.use('/health', healthRoutes)
router.use('/auth', authRoutes)
router.use('/utilisateurs', utilisateursRoutes)

// Phase 2 — administration
router.use('/filieres', filieresRouter)
router.use('/classes', classesRouter)
router.use('/inscriptions', inscriptionsRouter)
router.use('/affectations', affectationsRouter)
router.use('/journal-audit', journalAuditRouter)

// Phases 3 & 4 — soumission et validation des sujets
router.use('/projets', projetsRoutes)
router.use('/ia', iaRoutes)

// Phase 5 — gestion documentaire
router.use('/documents', documentsRoutes)

// Phase 8 — communication temps réel
router.use('/messages', messagesRouter)
router.use('/notifications', notificationsRouter)

// Phase 11 — réunions de suivi
router.use('/reunions', reunionsRoutes)

// Phase 12 — import Excel des comptes et des affectations
router.use('/import', importRoutes)

// Phase 10 — soutenances et notes
router.use('/soutenances', soutenancesRoutes)
router.use('/notes', notesRoutes)

// Phase 9 & 13 — tableaux de bord, statistiques, archives
router.use('/statistiques', statistiquesRoutes)

// Espace encadrant — vues transverses (Mes étudiants)
router.use('/encadrant', encadrantRoutes)

export default router
