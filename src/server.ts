import { createServer } from 'http'
import app from './app'
import { env } from './config/env'
import { prisma } from './config/prisma'
import {
  arreterPlanificateurRappels,
  demarrerPlanificateurRappels,
} from './services/rappel-reunion.service'
import {
  arreterPlanificateurRappelsSoutenances,
  demarrerPlanificateurRappelsSoutenances,
} from './services/rappel-soutenance.service'
import { initSockets } from './sockets'

const httpServer = createServer(app)
initSockets(httpServer)
demarrerPlanificateurRappels()
demarrerPlanificateurRappelsSoutenances()

httpServer.listen(env.PORT, () => {
  console.log(`API running on http://localhost:${env.PORT}`)
  console.log(`Health check: http://localhost:${env.PORT}/api/health`)
})

/** Close DB connections and the HTTP server before exiting. */
async function shutdown(signal: string) {
  console.log(`\n${signal} received — shutting down.`)
  arreterPlanificateurRappels()
  arreterPlanificateurRappelsSoutenances()
  httpServer.close()
  await prisma.$disconnect()
  process.exit(0)
}

process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))
