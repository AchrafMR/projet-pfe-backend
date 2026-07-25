/**
 * Vérification des critères de la Phase 9 (tableaux de bord, avancement).
 * Lancer le backend, puis : npx tsx scripts/verif-phase9.ts
 *
 * Les documents / analyses / notes (conditions du barème) sont insérés via
 * Prisma : le script partage la base du serveur, pas besoin de clé IA réelle.
 */
import { execSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { prisma } from '../src/config/prisma'

const BASE = 'http://localhost:5000/api'
const CHEMIN_PSQL = 'C:/Program Files/PostgreSQL/18/bin/psql.exe'
const CHEMIN_SQL_TEMP =
  'C:/Users/ThinkPad/AppData/Local/Temp/claude/c--Users-ThinkPad-Desktop-pfe-project/89ef23c0-efa1-4cc6-a6da-6c53a2809a18/scratchpad/normaliser-mdp-phase9.sql'

function normaliserMotsDePasse(emails: string[]) {
  const liste = emails.map((e) => `'${e}'`).join(', ')
  const sql = `UPDATE users SET "motDePasse" = (SELECT "motDePasse" FROM users WHERE email = 'admin.scripts@pfe.local'), "doitChangerMotDePasse" = false, "tentativesEchouees" = 0, "verrouilleJusqua" = NULL WHERE email IN (${liste});`
  writeFileSync(CHEMIN_SQL_TEMP, sql, 'utf8')
  execSync(`"${CHEMIN_PSQL}" -U postgres -h localhost -p 5432 -d pfe_platform_db -f "${CHEMIN_SQL_TEMP}"`, {
    env: { ...process.env, PGPASSWORD: '2003' },
    stdio: 'pipe',
  })
}

let echecs = 0
function verifier(intitule: string, condition: boolean, detail = '') {
  if (!condition) echecs++
  console.log(`${condition ? 'OK   ' : 'ECHEC'} ${intitule}${detail ? ` — ${detail}` : ''}`)
}

async function appel(methode: string, chemin: string, options: { jeton?: string; corps?: unknown } = {}) {
  const rep = await fetch(`${BASE}${chemin}`, {
    method: methode,
    headers: {
      'Content-Type': 'application/json',
      ...(options.jeton && { Authorization: `Bearer ${options.jeton}` }),
    },
    ...(options.corps !== undefined && { body: JSON.stringify(options.corps) }),
  })
  const json = (await rep.json()) as { success: boolean; data?: Record<string, unknown>; error?: { code: string; message: string } }
  return { statut: rep.status, ...json }
}

async function connexion(email: string) {
  const r = await appel('POST', '/auth/connexion', { corps: { email, motDePasse: 'Password123' } })
  return (r.data as { accessToken: string }).accessToken
}

async function creerUtilisateur(jetonAdmin: string, email: string, nomComplet: string, role: 'etudiant' | 'encadrant') {
  const r = await appel('POST', '/utilisateurs', { jeton: jetonAdmin, corps: { email, nomComplet, role } })
  return (r.data!.utilisateur as { id: string }).id
}

const DESCRIPTION_VALIDE =
  "Ce projet vise à concevoir une plateforme web de suivi des projets de fin d'études, avec messagerie, réunions et assistance IA pour la revue de code et l'analyse du rapport final."

async function avancementDe(jeton: string, projetId: string) {
  const r = await appel('GET', `/projets/${projetId}/avancement`, { jeton })
  return (r.data?.avancement as { pourcentage: number }).pourcentage
}

async function main() {
  const suffixe = Date.now().toString().slice(-6)
  const jetonAdmin = await connexion('admin.scripts@pfe.local')
  const annee = '2025-2026'

  const emailEnc = `enc.p9.${suffixe}@pfe.local`
  const emailEtu1 = `etu1.p9.${suffixe}@pfe.local`
  const emailEtu2 = `etu2.p9.${suffixe}@pfe.local`

  const encId = await creerUtilisateur(jetonAdmin, emailEnc, 'Encadrant P9', 'encadrant')
  const etu1Id = await creerUtilisateur(jetonAdmin, emailEtu1, 'Etudiant PFE P9', 'etudiant')
  const etu2Id = await creerUtilisateur(jetonAdmin, emailEtu2, 'Etudiant Stage P9', 'etudiant')
  normaliserMotsDePasse([emailEnc, emailEtu1, emailEtu2])

  const jetonEnc = await connexion(emailEnc)
  const jetonEtu1 = await connexion(emailEtu1)
  const jetonEtu2 = await connexion(emailEtu2)

  const filiere = await appel('POST', '/filieres', { jeton: jetonAdmin, corps: { nom: `Filière P9 ${suffixe}` } })
  const filiereId = (filiere.data!.filiere as { id: string }).id
  const classe = await appel('POST', '/classes', { jeton: jetonAdmin, corps: { filiereId, nom: `GL-P9-${suffixe}`, anneeAcademique: annee } })
  const classeId = (classe.data!.classe as { id: string }).id
  for (const etuId of [etu1Id, etu2Id]) {
    await appel('POST', '/inscriptions', { jeton: jetonAdmin, corps: { etudiantId: etuId, classeId, anneeAcademique: annee } })
    await appel('POST', '/affectations', { jeton: jetonAdmin, corps: { etudiantId: etuId, encadrantId: encId, anneeAcademique: annee } })
  }

  console.log('\n=== Phase 9 — Avancement (barème) ===\n')

  // Étudiant 1 (PFE) — progression étape par étape.
  const r1 = await appel('POST', '/projets', { jeton: jetonEtu1, corps: { titre: 'Projet PFE P9', description: DESCRIPTION_VALIDE, type: 'pfe' } })
  const projet1 = (r1.data!.projet as { id: string }).id
  verifier('Sujet soumis → 10 %', (await avancementDe(jetonEtu1, projet1)) === 10)

  await appel('PATCH', `/projets/${projet1}/statut`, { jeton: jetonEnc, corps: { statut: 'valide' } })
  verifier('Sujet validé → 30 %', (await avancementDe(jetonEtu1, projet1)) === 30)

  const docRapport1 = await prisma.document.create({ data: { projetId: projet1, type: 'rapport', urlFichier: 'r1.pdf', estCourante: true } })
  verifier('Rapport déposé → 50 %', (await avancementDe(jetonEtu1, projet1)) === 50)

  const docCode1 = await prisma.document.create({ data: { projetId: projet1, type: 'code', urlFichier: 'c1.zip', estCourante: true } })
  verifier('Code déposé → 65 %', (await avancementDe(jetonEtu1, projet1)) === 65)

  await prisma.analyseRapport.create({ data: { documentId: docRapport1.id, declenchePar: encId, statut: 'terminee', scoreClarte: 80, scoreGlobal: 78 } })
  await prisma.revueCode.create({ data: { documentId: docCode1.id, declenchePar: encId, statut: 'terminee', scoreQualite: 75 } })
  verifier('Revues IA terminées → 85 %', (await avancementDe(jetonEtu1, projet1)) === 85)

  await prisma.note.create({ data: { projetId: projet1, noteRapport: 16, noteSoutenance: 14, noteCode: 12, noteFinale: 14.4, statut: 'validee', dateValidation: new Date() } })
  verifier('Note validée → 100 %', (await avancementDe(jetonEtu1, projet1)) === 100)

  // Étudiant 2 (stage sans code) — doit atteindre 100 % sans étape « Code déposé ».
  const r2 = await appel('POST', '/projets', { jeton: jetonEtu2, corps: { titre: 'Stage P9', description: DESCRIPTION_VALIDE, type: 'stage' } })
  const projet2 = (r2.data!.projet as { id: string }).id
  await appel('PATCH', `/projets/${projet2}/statut`, { jeton: jetonEnc, corps: { statut: 'valide' } })
  const docRapport2 = await prisma.document.create({ data: { projetId: projet2, type: 'rapport', urlFichier: 'r2.pdf', estCourante: true } })
  await prisma.analyseRapport.create({ data: { documentId: docRapport2.id, declenchePar: encId, statut: 'terminee', scoreClarte: 70, scoreGlobal: 68 } })
  verifier('Stage sans code : IA terminée → 85 % (code non bloquant)', (await avancementDe(jetonEtu2, projet2)) === 85)
  await prisma.note.create({ data: { projetId: projet2, noteRapport: 15, noteSoutenance: 13, noteFinale: 14, statut: 'validee', dateValidation: new Date() } })
  verifier('Stage sans code : note validée → 100 %', (await avancementDe(jetonEtu2, projet2)) === 100)

  console.log('\n=== Phase 9 — Tableaux de bord scopés ===\n')

  const dashEtu = await appel('GET', '/statistiques/tableau-de-bord', { jeton: jetonEtu1 })
  verifier('Dashboard étudiant : rôle etudiant', (dashEtu.data as { role: string }).role === 'etudiant')
  verifier('Dashboard étudiant : avancement présent', ((dashEtu.data as { avancement: { pourcentage: number } }).avancement?.pourcentage) === 100)

  const dashEnc = await appel('GET', '/statistiques/tableau-de-bord', { jeton: jetonEnc })
  const enc = dashEnc.data as { role: string; totaux: { etudiants: number }; actionsEnAttente: { sujetsAValider: number } }
  verifier('Dashboard encadrant : rôle encadrant (pas de stats globales)', enc.role === 'encadrant')
  verifier('Dashboard encadrant : 2 étudiants', enc.totaux.etudiants === 2, `reçu ${enc.totaux.etudiants}`)
  verifier('Dashboard encadrant : 0 sujet à valider (les 2 sont validés)', enc.actionsEnAttente.sujetsAValider === 0)

  const dashAdmin = await appel('GET', '/statistiques/tableau-de-bord', { jeton: jetonAdmin, corps: undefined })
  const admin = dashAdmin.data as { role: string; totaux: { projets: number }; parStatut: { statut: string; count: number }[]; ia: { revuesTotal: number } }
  verifier('Dashboard admin : rôle administration', admin.role === 'administration')
  verifier('Dashboard admin : compte des projets réel (>= 2)', admin.totaux.projets >= 2)
  verifier('Dashboard admin : parStatut contient les projets validés', (admin.parStatut.find((s) => s.statut === 'valide')?.count ?? 0) >= 2)
  verifier('Dashboard admin : usage IA reflété (>= 1 revue)', admin.ia.revuesTotal >= 1)

  // Filtre admin par année : les projets de cette promo doivent ressortir.
  const dashFiltre = await appel('GET', `/statistiques/tableau-de-bord?anneeAcademique=${annee}`, { jeton: jetonAdmin })
  verifier('Dashboard admin filtré par année : projets présents', (dashFiltre.data as { totaux: { projets: number } }).totaux.projets >= 2)

  console.log(`\n${echecs === 0 ? 'TOUS LES CRITÈRES PASSENT' : `${echecs} CRITÈRE(S) EN ÉCHEC`}\n`)
  await prisma.$disconnect()
  process.exit(echecs === 0 ? 0 : 1)
}

main().catch(async (e) => {
  console.error(e)
  await prisma.$disconnect()
  process.exit(1)
})
