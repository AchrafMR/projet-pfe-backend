/**
 * Vérification du contrôle d'accès par rôle (critère de validation Phase 1).
 *
 * Monte les middlewares RÉELS (`verifierAuth` + `verifierRole`) sur une app
 * Express minimale et vérifie qu'un étudiant est bien refusé sur une route
 * réservée à l'administration.
 *
 * Les routes admin arrivent en Phase 2 ; ce script prouve d'ici là que le
 * middleware fait son travail. Lancer avec : npx tsx scripts/verif-roles.ts
 */
import express from 'express'
import request from 'supertest'
import { verifierAuth, verifierRole } from '../src/middlewares/auth.middleware'
import { errorHandler } from '../src/middlewares/error-handler'
import { authService } from '../src/services/auth.service'
import { prisma } from '../src/config/prisma'

const app = express()
app.use(express.json())
app.get(
  '/reserve-admin',
  verifierAuth,
  verifierRole('administration'),
  (_req, res) => void res.json({ success: true, data: { message: 'accès accordé' } }),
)
app.get(
  '/reserve-encadrant-admin',
  verifierAuth,
  verifierRole('encadrant', 'administration'),
  (_req, res) => void res.json({ success: true, data: { message: 'accès accordé' } }),
)
app.use(errorHandler)

let echecs = 0

function verifier(intitule: string, attendu: number, obtenu: number, detail = '') {
  const ok = attendu === obtenu
  if (!ok) echecs++
  console.log(`${ok ? 'OK  ' : 'ECHEC'} ${String(obtenu).padEnd(4)} (attendu ${attendu})  ${intitule}${detail}`)
}

async function main() {
  const jetons: Record<string, string> = {}
  for (const [role, email] of [
    ['etudiant', 'etudiant@pfe.local'],
    ['encadrant', 'encadrant@pfe.local'],
    ['administration', 'admin@pfe.local'],
  ] as const) {
    const { accessToken } = await authService.connexion(email, 'Password123')
    jetons[role] = accessToken
  }

  console.log('\n--- Route réservée à `administration` ---')
  for (const role of ['etudiant', 'encadrant', 'administration'] as const) {
    const rep = await request(app)
      .get('/reserve-admin')
      .set('Authorization', `Bearer ${jetons[role]}`)
    const attendu = role === 'administration' ? 200 : 403
    verifier(`rôle ${role}`, attendu, rep.status, rep.status === 403 ? ` — ${rep.body.error.code}` : '')
  }

  console.log('\n--- Route réservée à `encadrant` + `administration` ---')
  for (const role of ['etudiant', 'encadrant', 'administration'] as const) {
    const rep = await request(app)
      .get('/reserve-encadrant-admin')
      .set('Authorization', `Bearer ${jetons[role]}`)
    const attendu = role === 'etudiant' ? 403 : 200
    verifier(`rôle ${role}`, attendu, rep.status)
  }

  console.log('\n--- Sans authentification ---')
  const sansJeton = await request(app).get('/reserve-admin')
  verifier('aucun token', 401, sansJeton.status, ` — ${sansJeton.body.error.code}`)

  console.log(echecs === 0 ? '\nTous les contrôles passent.' : `\n${echecs} contrôle(s) en échec.`)
  await prisma.$disconnect()
  process.exit(echecs === 0 ? 0 : 1)
}

void main()
