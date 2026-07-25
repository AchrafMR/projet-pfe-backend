/**
 * Vérification des critères de la Phase 13 (compléments : PDF, calendrier &
 * conflits, archives, rappels). Lancer le backend, puis :
 * npx tsx scripts/verif-phase13.ts
 *
 * Le rappel de soutenance est prouvé en appelant directement
 * `executerRappelsSoutenances()` (base partagée), sans attendre le balayage.
 */
import { execSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { prisma } from '../src/config/prisma'
import { executerRappelsSoutenances } from '../src/services/rappel-soutenance.service'

const BASE = 'http://localhost:5000/api'
const CHEMIN_PSQL = 'C:/Program Files/PostgreSQL/18/bin/psql.exe'
const CHEMIN_SQL_TEMP =
  'C:/Users/ThinkPad/AppData/Local/Temp/claude/c--Users-ThinkPad-Desktop-pfe-project/89ef23c0-efa1-4cc6-a6da-6c53a2809a18/scratchpad/normaliser-mdp-phase13.sql'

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
    headers: { 'Content-Type': 'application/json', ...(options.jeton && { Authorization: `Bearer ${options.jeton}` }) },
    ...(options.corps !== undefined && { body: JSON.stringify(options.corps) }),
  })
  const json = (await rep.json()) as { success: boolean; data?: Record<string, unknown>; error?: { code: string; message: string } }
  return { statut: rep.status, ...json }
}

/** Appel binaire (PDF) : renvoie statut, content-type et taille. */
async function appelBrut(chemin: string, jeton: string) {
  const rep = await fetch(`${BASE}${chemin}`, { headers: { Authorization: `Bearer ${jeton}` } })
  const buf = rep.ok ? Buffer.from(await rep.arrayBuffer()) : Buffer.alloc(0)
  return { statut: rep.status, type: rep.headers.get('content-type') ?? '', taille: buf.length, buf }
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
  "Plateforme web de suivi des projets de fin d'études avec messagerie, réunions, soutenances et assistance IA pour la revue de code et l'analyse du rapport."
const dansHeures = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString()

async function main() {
  const suffixe = Date.now().toString().slice(-6)
  const jetonAdmin = await connexion('admin.scripts@pfe.local')
  const annee = `20${suffixe.slice(0, 2)}-20${(Number(suffixe.slice(0, 2)) + 1).toString().padStart(2, '0')}`

  const emailEnc = `enc.p13.${suffixe}@pfe.local`
  const emailEtu1 = `etu1.p13.${suffixe}@pfe.local`
  const emailEtu2 = `etu2.p13.${suffixe}@pfe.local`
  const encId = await creerUtilisateur(jetonAdmin, emailEnc, 'Encadrant P13', 'encadrant')
  const etu1Id = await creerUtilisateur(jetonAdmin, emailEtu1, 'Etudiant P13 A', 'etudiant')
  const etu2Id = await creerUtilisateur(jetonAdmin, emailEtu2, 'Etudiant P13 B', 'etudiant')
  normaliserMotsDePasse([emailEnc, emailEtu1, emailEtu2])
  const jetonEnc = await connexion(emailEnc)
  const jetonEtu1 = await connexion(emailEtu1)
  const jetonEtu2 = await connexion(emailEtu2)

  const filiere = await appel('POST', '/filieres', { jeton: jetonAdmin, corps: { nom: `Filière P13 ${suffixe}` } })
  const filiereId = (filiere.data!.filiere as { id: string }).id
  const classe = await appel('POST', '/classes', { jeton: jetonAdmin, corps: { filiereId, nom: `GL-P13-${suffixe}`, anneeAcademique: annee } })
  const classeId = (classe.data!.classe as { id: string }).id
  for (const etuId of [etu1Id, etu2Id]) {
    await appel('POST', '/inscriptions', { jeton: jetonAdmin, corps: { etudiantId: etuId, classeId, anneeAcademique: annee } })
    await appel('POST', '/affectations', { jeton: jetonAdmin, corps: { etudiantId: etuId, encadrantId: encId, anneeAcademique: annee } })
  }

  async function projetValide(jetonEtu: string, titre: string) {
    const r = await appel('POST', '/projets', { jeton: jetonEtu, corps: { titre, description: DESCRIPTION_VALIDE, type: 'pfe' } })
    const id = (r.data!.projet as { id: string }).id
    await appel('PATCH', `/projets/${id}/statut`, { jeton: jetonEnc, corps: { statut: 'valide' } })
    return id
  }
  const projet1 = await projetValide(jetonEtu1, 'Projet P13 A')
  const projet2 = await projetValide(jetonEtu2, 'Projet P13 B')

  // Notes : projet1 validée (PDF étudiant OK), projet2 proposée (PDF étudiant refusé).
  await prisma.note.create({ data: { projetId: projet1, noteRapport: 15, noteSoutenance: 14, noteCode: 13, noteFinale: 14.2, commentaireEncadrant: 'Très bon travail.', statut: 'validee', dateValidation: new Date() } })
  await prisma.note.create({ data: { projetId: projet2, noteRapport: 12, noteSoutenance: 11, noteFinale: 11.5, statut: 'proposee' } })

  console.log('\n=== Phase 13 — Export PDF ===\n')

  const pdfEtu1 = await appelBrut(`/notes/${projet1}/export-pdf`, jetonEtu1)
  verifier('PDF étudiant (note validée) : 200 + application/pdf', pdfEtu1.statut === 200 && pdfEtu1.type.includes('application/pdf'))
  verifier('PDF non vide et signature %PDF', pdfEtu1.taille > 500 && pdfEtu1.buf.subarray(0, 4).toString() === '%PDF')

  const pdfEtu2 = await appelBrut(`/notes/${projet2}/export-pdf`, jetonEtu2)
  verifier('PDF étudiant refusé tant que la note n’est pas validée (403)', pdfEtu2.statut === 403)

  const pdfEnc = await appelBrut(`/notes/${projet1}/export-pdf`, jetonEnc)
  verifier('PDF encadrant (version enrichie) : 200', pdfEnc.statut === 200 && pdfEnc.type.includes('application/pdf'))

  const pdfEtuAutre = await appelBrut(`/notes/${projet1}/export-pdf`, jetonEtu2)
  verifier('PDF d’un projet tiers refusé (403)', pdfEtuAutre.statut === 403)

  console.log('\n=== Phase 13 — Calendrier & conflits ===\n')

  // Deux soutenances qui se chevauchent dans la même salle → conflit.
  await appel('POST', '/soutenances', { jeton: jetonAdmin, corps: { projetId: projet1, dateHeure: dansHeures(26), dureeMinutes: 60, salle: `B-${suffixe}`, jury: [] } })
  await appel('POST', '/soutenances', { jeton: jetonAdmin, corps: { projetId: projet2, dateHeure: dansHeures(26.5), dureeMinutes: 60, salle: `B-${suffixe}`, jury: [] } })

  const conflitsRep = await appel('GET', `/soutenances/conflits?anneeAcademique=${annee}`, { jeton: jetonAdmin })
  const conflits = (conflitsRep.data?.conflits ?? []) as Array<{ raisons: string[] }>
  verifier('Chevauchement dans la même salle signalé', conflits.length >= 1, `${conflits.length} conflit(s)`)
  verifier('Raison « Salle » présente', conflits.some((c) => c.raisons.some((r) => r.startsWith('Salle'))))

  const cal = await appel('GET', `/soutenances/calendrier?anneeAcademique=${annee}`, { jeton: jetonAdmin })
  const soutenances = (cal.data?.soutenances ?? []) as unknown[]
  verifier('Calendrier renvoie les soutenances de l’année', soutenances.length >= 2, `${soutenances.length}`)

  const calEnc = await appel('GET', '/soutenances/calendrier', { jeton: jetonEnc })
  verifier('Calendrier réservé à l’admin (encadrant 403)', calEnc.statut === 403)
  const conflitEnc = await appel('GET', '/soutenances/conflits', { jeton: jetonEtu1 })
  verifier('Conflits réservés à l’admin (étudiant 403)', conflitEnc.statut === 403)

  console.log('\n=== Phase 13 — Archives ===\n')

  const archives = await appel('GET', '/statistiques/archives', { jeton: jetonAdmin })
  const annees = (archives.data?.annees ?? []) as Array<{ anneeAcademique: string; projets: number }>
  const ligne = annees.find((a) => a.anneeAcademique === annee)
  verifier('Archives : l’année de test est présente', Boolean(ligne), annee)
  verifier('Archives : compte des projets correct pour l’année', (ligne?.projets ?? 0) >= 2)
  const archivesEnc = await appel('GET', '/statistiques/archives', { jeton: jetonEnc })
  verifier('Archives réservées à l’admin (encadrant 403)', archivesEnc.statut === 403)

  console.log('\n=== Phase 13 — Rappel d’échéance (envoi unique) ===\n')

  const premier = await executerRappelsSoutenances()
  verifier('Rappel envoyé pour les soutenances à venir', premier >= 2, `${premier} envoyé(s)`)
  const second = await executerRappelsSoutenances()
  verifier('Aucun rappel en double au second passage', second === 0, `${second} envoyé(s)`)

  console.log(`\n${echecs === 0 ? 'TOUS LES CRITÈRES PASSENT' : `${echecs} CRITÈRE(S) EN ÉCHEC`}\n`)
  await prisma.$disconnect()
  process.exit(echecs === 0 ? 0 : 1)
}

main().catch(async (e) => {
  console.error(e)
  await prisma.$disconnect()
  process.exit(1)
})
