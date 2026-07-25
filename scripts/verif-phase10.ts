/**
 * Vérification des critères de validation de la Phase 10 (soutenances et notes).
 * Lancer le backend, puis : npx tsx scripts/verif-phase10.ts
 *
 * Les documents et analyses IA (conditions de notation) sont insérés directement
 * en base via Prisma : le script partage la base du serveur, ce qui évite de
 * dépendre d'une vraie clé Gemini pour prouver la logique métier de la note.
 */
import { execSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { prisma } from '../src/config/prisma'

const BASE = 'http://localhost:5000/api'
const CHEMIN_PSQL = 'C:/Program Files/PostgreSQL/18/bin/psql.exe'
const CHEMIN_SQL_TEMP =
  'C:/Users/ThinkPad/AppData/Local/Temp/claude/c--Users-ThinkPad-Desktop-pfe-project/89ef23c0-efa1-4cc6-a6da-6c53a2809a18/scratchpad/normaliser-mdp-phase10.sql'

// Poids par défaut (env). Doivent rester en phase avec POIDS_NOTE_* du backend.
const P_RAPPORT = 0.4
const P_SOUTENANCE = 0.4
const P_CODE = 0.2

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
  const json = (await rep.json()) as {
    success: boolean
    data?: Record<string, unknown>
    error?: { code: string; message: string }
  }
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
  "Ce projet vise à concevoir une plateforme web de suivi des projets de fin d'études, avec messagerie, réunions de suivi et assistance par IA pour la revue de code et l'analyse du rapport final."

const dansHeures = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString()

async function main() {
  const suffixe = Date.now().toString().slice(-6)
  const jetonAdmin = await connexion('admin.scripts@pfe.local')
  const annee = '2025-2026'

  // --- Comptes ---------------------------------------------------------------
  const emailEnc = `enc.p10.${suffixe}@pfe.local`
  const emailEncAutre = `enc2.p10.${suffixe}@pfe.local`
  const emailEtu1 = `etu1.p10.${suffixe}@pfe.local`
  const emailEtu2 = `etu2.p10.${suffixe}@pfe.local`
  const emailEtu3 = `etu3.p10.${suffixe}@pfe.local`

  const encId = await creerUtilisateur(jetonAdmin, emailEnc, 'Encadrant P10', 'encadrant')
  const encAutreId = await creerUtilisateur(jetonAdmin, emailEncAutre, 'Autre Encadrant', 'encadrant')
  const etu1Id = await creerUtilisateur(jetonAdmin, emailEtu1, 'Etudiant PFE', 'etudiant')
  const etu2Id = await creerUtilisateur(jetonAdmin, emailEtu2, 'Etudiant Stage', 'etudiant')
  const etu3Id = await creerUtilisateur(jetonAdmin, emailEtu3, 'Etudiant Sans Analyse', 'etudiant')

  normaliserMotsDePasse([emailEnc, emailEncAutre, emailEtu1, emailEtu2, emailEtu3])

  const jetonEnc = await connexion(emailEnc)
  const jetonEncAutre = await connexion(emailEncAutre)
  const jetonEtu1 = await connexion(emailEtu1)
  const jetonEtu2 = await connexion(emailEtu2)
  const jetonEtu3 = await connexion(emailEtu3)

  // --- Filière / classe / inscriptions (pour Mes étudiants) ------------------
  const filiere = await appel('POST', '/filieres', {
    jeton: jetonAdmin,
    corps: { nom: `Filière P10 ${suffixe}` },
  })
  const filiereId = (filiere.data!.filiere as { id: string }).id
  const classe = await appel('POST', '/classes', {
    jeton: jetonAdmin,
    corps: { filiereId, nom: `GL-P10-${suffixe}`, anneeAcademique: annee },
  })
  const classeId = (classe.data!.classe as { id: string }).id

  for (const etuId of [etu1Id, etu2Id, etu3Id]) {
    await appel('POST', '/inscriptions', {
      jeton: jetonAdmin,
      corps: { etudiantId: etuId, classeId, anneeAcademique: annee },
    })
    await appel('POST', '/affectations', {
      jeton: jetonAdmin,
      corps: { etudiantId: etuId, encadrantId: encId, anneeAcademique: annee },
    })
  }

  // --- Projets : soumission (étudiant) puis validation (encadrant) -----------
  async function soumettreEtValider(jetonEtu: string, type: 'pfe' | 'stage', titre: string) {
    const r = await appel('POST', '/projets', {
      jeton: jetonEtu,
      corps: { titre, description: DESCRIPTION_VALIDE, type },
    })
    const projetId = (r.data!.projet as { id: string }).id
    await appel('PATCH', `/projets/${projetId}/statut`, {
      jeton: jetonEnc,
      corps: { statut: 'valide' },
    })
    return projetId
  }

  const projet1 = await soumettreEtValider(jetonEtu1, 'pfe', 'Plateforme PFE (avec code)')
  const projet2 = await soumettreEtValider(jetonEtu2, 'stage', 'Rapport de stage (sans code)')

  // --- Documents + analyses IA terminées (conditions de notation) ------------
  // Projet 1 : rapport + code, les deux analyses terminées.
  const docRapport1 = await prisma.document.create({
    data: { projetId: projet1, type: 'rapport', urlFichier: 'rapport1.pdf', nomFichier: 'rapport.pdf', estCourante: true },
  })
  const docCode1 = await prisma.document.create({
    data: { projetId: projet1, type: 'code', urlFichier: 'code1.zip', nomFichier: 'code.zip', estCourante: true },
  })
  await prisma.analyseRapport.create({
    data: { documentId: docRapport1.id, declenchePar: encId, statut: 'terminee', scoreClarte: 80, scoreGlobal: 78 },
  })
  await prisma.revueCode.create({
    data: { documentId: docCode1.id, declenchePar: encId, statut: 'terminee', scoreQualite: 75 },
  })

  // Projet 2 : rapport seulement (stage sans code), analyse terminée.
  const docRapport2 = await prisma.document.create({
    data: { projetId: projet2, type: 'rapport', urlFichier: 'rapport2.pdf', nomFichier: 'rapport.pdf', estCourante: true },
  })
  await prisma.analyseRapport.create({
    data: { documentId: docRapport2.id, declenchePar: encId, statut: 'terminee', scoreClarte: 70, scoreGlobal: 68 },
  })

  console.log('\n=== Phase 10 — Soutenances et notes ===\n')

  // --- Notes : proposition (encadrant) ---------------------------------------
  const noteRapport1 = 16
  const noteSoutenance1 = 14
  const noteCode1 = 12
  const attenduFinale1 =
    Math.round((P_RAPPORT * noteRapport1 + P_SOUTENANCE * noteSoutenance1 + P_CODE * noteCode1) * 100) / 100

  const propose1 = await appel('POST', `/notes/${projet1}`, {
    jeton: jetonEnc,
    corps: {
      noteRapport: noteRapport1,
      noteSoutenance: noteSoutenance1,
      noteCode: noteCode1,
      commentaireEncadrant: 'Bon travail global.',
      noteFinale: 20, // valeur pirate : doit être ignorée (calcul backend)
    },
  })
  const note1 = propose1.data?.note as { id: string; noteFinale: number; statut: string } | undefined
  verifier('Encadrant propose une note (201)', propose1.statut === 201, `statut ${propose1.statut}`)
  verifier(
    'noteFinale calculée backend avec code (40/40/20)',
    note1?.noteFinale === attenduFinale1,
    `attendu ${attenduFinale1}, reçu ${note1?.noteFinale}`,
  )
  verifier('noteFinale envoyée par le client ignorée', note1?.noteFinale !== 20)
  verifier('Note initiale au statut proposee', note1?.statut === 'proposee')

  // --- Confidentialité étudiant : rien avant validation ----------------------
  const vueEtu1Avant = await appel('GET', `/notes/${projet1}`, { jeton: jetonEtu1 })
  const noteMasquee = vueEtu1Avant.data?.note as Record<string, unknown> | null
  verifier(
    'Étudiant ne voit aucune valeur tant que non validée',
    noteMasquee?.disponible === false && noteMasquee?.noteFinale === undefined,
    JSON.stringify(noteMasquee),
  )

  // --- Validation (admin) ----------------------------------------------------
  const valide1 = await appel('PATCH', `/notes/${note1!.id}/valider`, {
    jeton: jetonAdmin,
    corps: { commentaireAdmin: 'Validé.' },
  })
  verifier('Admin valide la note (200)', valide1.statut === 200)
  verifier('Note passe à validee', (valide1.data?.note as { statut: string })?.statut === 'validee')

  const vueEtu1Apres = await appel('GET', `/notes/${projet1}`, { jeton: jetonEtu1 })
  const noteVisible = vueEtu1Apres.data?.note as { noteFinale: number; statut: string } | null
  verifier(
    'Étudiant voit la note une fois validée',
    noteVisible?.statut === 'validee' && noteVisible?.noteFinale === attenduFinale1,
    `reçu ${noteVisible?.noteFinale}`,
  )

  // --- Renormalisation sans code (stage) -------------------------------------
  const noteRapport2 = 15
  const noteSoutenance2 = 13
  const attenduFinale2 = Math.round(((noteRapport2 + noteSoutenance2) / 2) * 100) / 100

  const propose2 = await appel('POST', `/notes/${projet2}`, {
    jeton: jetonEnc,
    corps: { noteRapport: noteRapport2, noteSoutenance: noteSoutenance2 },
  })
  const note2 = propose2.data?.note as { id: string; noteFinale: number; noteCode: number | null } | undefined
  verifier('Note proposée sans code (stage) (201)', propose2.statut === 201, `statut ${propose2.statut}`)
  verifier('noteCode absente conservée à null', note2?.noteCode === null)
  verifier(
    'noteFinale renormalisée 50/50 sans code',
    note2?.noteFinale === attenduFinale2,
    `attendu ${attenduFinale2}, reçu ${note2?.noteFinale}`,
  )

  // --- Rejet motivé ----------------------------------------------------------
  const rejetSansComm = await appel('PATCH', `/notes/${note2!.id}/rejeter`, {
    jeton: jetonAdmin,
    corps: { commentaireAdmin: 'x' },
  })
  verifier('Rejet sans commentaire suffisant refusé (400)', rejetSansComm.statut === 400)

  const rejet = await appel('PATCH', `/notes/${note2!.id}/rejeter`, {
    jeton: jetonAdmin,
    corps: { commentaireAdmin: 'Merci de revoir la note de soutenance.' },
  })
  verifier('Admin renvoie la note pour correction (200)', rejet.statut === 200)
  verifier(
    'Statut rejetee distinct de proposee',
    (rejet.data?.note as { statut: string })?.statut === 'rejetee',
  )

  // --- Conditions de notation : aucun document ni analyse --------------------
  // Étudiant 3 : projet validé mais sans rapport déposé ni analyse terminée.
  const projet3 = await soumettreEtValider(jetonEtu3, 'pfe', 'Projet sans analyses')
  const proposeSansCondition = await appel('POST', `/notes/${projet3}`, {
    jeton: jetonEnc,
    corps: { noteRapport: 12, noteSoutenance: 12 },
  })
  verifier(
    'Notation refusée sans rapport ni analyse terminée (400)',
    proposeSansCondition.statut === 400,
    `statut ${proposeSansCondition.statut}`,
  )

  // --- Contrôle d'accès ------------------------------------------------------
  const proposeAutreEnc = await appel('POST', `/notes/${projet1}`, {
    jeton: jetonEncAutre,
    corps: { noteRapport: 10, noteSoutenance: 10 },
  })
  verifier('Un autre encadrant ne peut pas noter (403)', proposeAutreEnc.statut === 403)

  const etudiantNote = await appel('POST', `/notes/${projet1}`, {
    jeton: jetonEtu1,
    corps: { noteRapport: 20, noteSoutenance: 20 },
  })
  verifier('Un étudiant ne peut pas proposer de note (403)', etudiantNote.statut === 403)

  const etuAutreVoitNote = await appel('GET', `/notes/${projet1}`, { jeton: jetonEtu2 })
  verifier('Un étudiant tiers n’accède pas à la note (403)', etuAutreVoitNote.statut === 403)

  // --- Soutenances -----------------------------------------------------------
  const planifEnc = await appel('POST', '/soutenances', {
    jeton: jetonEnc,
    corps: { projetId: projet1, dateHeure: dansHeures(48), jury: [] },
  })
  verifier('Encadrant ne peut pas planifier une soutenance (403)', planifEnc.statut === 403)

  const planif = await appel('POST', '/soutenances', {
    jeton: jetonAdmin,
    corps: {
      projetId: projet1,
      dateHeure: dansHeures(48),
      dureeMinutes: 45,
      salle: 'B204',
      jury: [{ utilisateurId: encId, role: 'rapporteur' }],
    },
  })
  const soutenance1 = planif.data?.soutenance as { id: string; salle: string; membresJury: unknown[] } | undefined
  verifier('Admin planifie la soutenance (201)', planif.statut === 201, `statut ${planif.statut}`)
  verifier('Jury enregistré', (soutenance1?.membresJury.length ?? 0) === 1)

  const doublon = await appel('POST', '/soutenances', {
    jeton: jetonAdmin,
    corps: { projetId: projet1, dateHeure: dansHeures(72), jury: [] },
  })
  verifier('Double planification refusée (409)', doublon.statut === 409)

  const vueEtu = await appel('GET', `/soutenances/${projet1}`, { jeton: jetonEtu1 })
  const soutVueEtu = vueEtu.data?.soutenance as { salle: string; dateHeure: string } | null
  verifier(
    'Étudiant voit date et salle de sa soutenance',
    soutVueEtu?.salle === 'B204' && Boolean(soutVueEtu?.dateHeure),
  )
  const vueEncSout = await appel('GET', `/soutenances/${projet1}`, { jeton: jetonEnc })
  verifier('Encadrant voit la soutenance', (vueEncSout.data?.soutenance as { salle: string })?.salle === 'B204')

  const vueEtuTiers = await appel('GET', `/soutenances/${projet1}`, { jeton: jetonEtu2 })
  verifier('Étudiant tiers n’accède pas à la soutenance (403)', vueEtuTiers.statut === 403)

  // --- Mes étudiants (encadrant) ---------------------------------------------
  const mesEtudiants = await appel('GET', '/encadrant/mes-etudiants', { jeton: jetonEnc })
  const liste = (mesEtudiants.data?.etudiants ?? []) as Array<{
    etudiant: { id: string }
    classe: { nom: string } | null
    filiere: { nom: string } | null
    projet: { id: string } | null
  }>
  const ligne1 = liste.find((l) => l.etudiant.id === etu1Id)
  verifier('Mes étudiants renvoie les étudiants affectés', liste.length >= 2, `${liste.length} lignes`)
  verifier(
    'Mes étudiants joint classe, filière et projet',
    Boolean(ligne1?.classe && ligne1?.filiere && ligne1?.projet),
  )

  const mesEtudiantsAutre = await appel('GET', '/encadrant/mes-etudiants', { jeton: jetonEncAutre })
  const listeAutre = (mesEtudiantsAutre.data?.etudiants ?? []) as unknown[]
  verifier('Un autre encadrant ne voit pas ces étudiants', listeAutre.length === 0, `${listeAutre.length} lignes`)

  const mesEtudiantsAdmin = await appel('GET', '/encadrant/mes-etudiants', { jeton: jetonAdmin })
  verifier('Route Mes étudiants réservée aux encadrants (403)', mesEtudiantsAdmin.statut === 403)

  console.log(`\n${echecs === 0 ? 'TOUS LES CRITÈRES PASSENT' : `${echecs} CRITÈRE(S) EN ÉCHEC`}\n`)
  await prisma.$disconnect()
  process.exit(echecs === 0 ? 0 : 1)
}

main().catch(async (e) => {
  console.error(e)
  await prisma.$disconnect()
  process.exit(1)
})
