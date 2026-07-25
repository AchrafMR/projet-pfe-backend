/**
 * Vérification des critères de validation de la Phase 5 (gestion documentaire).
 * Lancer le backend, puis : npx tsx scripts/verif-phase5.ts
 */
import { execSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const BASE = 'http://localhost:5000/api'
const CHEMIN_PSQL = 'C:/Program Files/PostgreSQL/18/bin/psql.exe'
const CHEMIN_SQL_TEMP =
  'C:/Users/ThinkPad/AppData/Local/Temp/claude/c--Users-ThinkPad-Desktop-pfe-project/89ef23c0-efa1-4cc6-a6da-6c53a2809a18/scratchpad/normaliser-mdp-phase5.sql'

/** Voir verif-phase3-4.ts : un hash bcrypt reste valide quel que soit le compte. */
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

async function appelMultipart(
  chemin: string,
  jeton: string,
  champs: Record<string, string>,
  fichier?: { nomFichier: string; contenu: Buffer; type: string },
) {
  const form = new FormData()
  for (const [cle, valeur] of Object.entries(champs)) form.append(cle, valeur)
  if (fichier) {
    form.append('fichier', new Blob([fichier.contenu], { type: fichier.type }), fichier.nomFichier)
  }
  const rep = await fetch(`${BASE}${chemin}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${jeton}` },
    body: form,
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
  "Ce projet vise à concevoir une plateforme web permettant de centraliser le suivi des projets de fin d'études, avec un module de messagerie, un tableau de bord et une assistance par IA pour la revue de code."

const PDF = { contenu: Buffer.from('%PDF-1.4 contenu factice'), type: 'application/pdf' }
const ZIP = { contenu: Buffer.from('PK contenu factice'), type: 'application/zip' }
const DOCX = {
  contenu: Buffer.from('PK contenu factice docx'),
  type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}
const PPTX = {
  contenu: Buffer.from('PK contenu factice pptx'),
  type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}

async function main() {
  const suffixe = Date.now().toString().slice(-6)
  const jetonAdmin = await connexion('admin.scripts@pfe.local')

  console.log('\n=== Préparation : affectations, sujets validés ===')
  const etu1 = await creerUtilisateur(jetonAdmin, `docs.etu1.${suffixe}@pfe.local`, 'Doc Étudiant Un', 'etudiant')
  const etu2 = await creerUtilisateur(jetonAdmin, `docs.etu2.${suffixe}@pfe.local`, 'Doc Étudiant Deux', 'etudiant')
  const enc1 = await creerUtilisateur(jetonAdmin, `docs.enc1.${suffixe}@pfe.local`, 'Doc Encadrant Un', 'encadrant')
  const enc2 = await creerUtilisateur(jetonAdmin, `docs.enc2.${suffixe}@pfe.local`, 'Doc Encadrant Deux', 'encadrant')

  normaliserMotsDePasse([
    `docs.etu1.${suffixe}@pfe.local`,
    `docs.etu2.${suffixe}@pfe.local`,
    `docs.enc1.${suffixe}@pfe.local`,
    `docs.enc2.${suffixe}@pfe.local`,
  ])

  await appel('POST', '/affectations', {
    jeton: jetonAdmin,
    corps: { etudiantId: etu1, encadrantId: enc1, anneeAcademique: '2025-2026' },
  })
  await appel('POST', '/affectations', {
    jeton: jetonAdmin,
    corps: { etudiantId: etu2, encadrantId: enc2, anneeAcademique: '2025-2026' },
  })

  const jetonEtu1 = await connexion(`docs.etu1.${suffixe}@pfe.local`)
  const jetonEtu2 = await connexion(`docs.etu2.${suffixe}@pfe.local`)
  const jetonEnc1 = await connexion(`docs.enc1.${suffixe}@pfe.local`)
  const jetonEnc2 = await connexion(`docs.enc2.${suffixe}@pfe.local`)

  const soumission = await appel('POST', '/projets', {
    jeton: jetonEtu1,
    corps: { titre: 'Projet à documenter', description: DESCRIPTION_VALIDE, type: 'pfe' },
  })
  const projetSoumis = (soumission.data?.projet as { id: string }).id

  const soumission2 = await appel('POST', '/projets', {
    jeton: jetonEtu2,
    corps: { titre: 'Projet non validé', description: DESCRIPTION_VALIDE, type: 'pfe' },
  })
  const projetNonValide = (soumission2.data?.projet as { id: string }).id

  console.log('\n=== Dépôt bloqué tant que le projet n’est pas validé ===')
  const uploadAvantValidation = await appelMultipart(
    '/documents',
    jetonEtu2,
    { projetId: projetNonValide, type: 'rapport' },
    { nomFichier: 'rapport.pdf', ...PDF },
  )
  verifier('upload refusé si projet non validé', uploadAvantValidation.statut === 400, uploadAvantValidation.error?.code)

  await appel('PATCH', `/projets/${projetSoumis}/statut`, { jeton: jetonEnc1, corps: { statut: 'valide' } })

  console.log('\n=== Contrainte XOR sur le type code ===')
  const codeSansRien = await appelMultipart('/documents', jetonEtu1, { projetId: projetSoumis, type: 'code' })
  verifier('code sans fichier ni repo refusé (400)', codeSansRien.statut === 400, codeSansRien.error?.code)

  const codeAvecLesDeux = await appelMultipart(
    '/documents',
    jetonEtu1,
    { projetId: projetSoumis, type: 'code', urlRepoGit: 'https://github.com/exemple/repo' },
    { nomFichier: 'code.zip', ...ZIP },
  )
  verifier('code avec fichier ET repo refusé (400)', codeAvecLesDeux.statut === 400, codeAvecLesDeux.error?.code)

  console.log('\n=== Contrainte extension / type ===')
  const mauvaiseExtension = await appelMultipart(
    '/documents',
    jetonEtu1,
    { projetId: projetSoumis, type: 'rapport' },
    { nomFichier: 'rapport.zip', ...ZIP },
  )
  verifier('extension incompatible avec le type refusée (400)', mauvaiseExtension.statut === 400, mauvaiseExtension.error?.code)

  console.log('\n=== Dépôts valides, versionnement ===')
  const rapportV1 = await appelMultipart(
    '/documents',
    jetonEtu1,
    { projetId: projetSoumis, type: 'rapport' },
    { nomFichier: 'rapport.pdf', ...PDF },
  )
  verifier('dépôt rapport v1 accepté (201)', rapportV1.statut === 201, rapportV1.error?.message)
  const docRapportV1 = rapportV1.data?.document as { version: number; estCourante: boolean }
  verifier('version 1, courante', docRapportV1?.version === 1 && docRapportV1?.estCourante === true)

  const rapportV2 = await appelMultipart(
    '/documents',
    jetonEtu1,
    { projetId: projetSoumis, type: 'rapport' },
    { nomFichier: 'rapport-v2.pdf', ...PDF },
  )
  verifier('redépôt crée la version 2', rapportV2.statut === 201 && (rapportV2.data?.document as { version: number })?.version === 2)

  const codeRepo = await appelMultipart('/documents', jetonEtu1, {
    projetId: projetSoumis,
    type: 'code',
    urlRepoGit: 'https://github.com/exemple/repo-pfe',
  })
  verifier('dépôt code via urlRepoGit accepté (201)', codeRepo.statut === 201, codeRepo.error?.message)

  const listeDocuments = await appel('GET', `/documents/${projetSoumis}`, { jeton: jetonEtu1 })
  const documents = (listeDocuments.data?.documents as { type: string; version: number; estCourante: boolean }[]) ?? []
  verifier(
    'l’ancienne version de rapport n’est plus courante',
    documents.some((d) => d.type === 'rapport' && d.version === 1 && d.estCourante === false),
  )
  verifier(
    'la nouvelle version de rapport est courante',
    documents.some((d) => d.type === 'rapport' && d.version === 2 && d.estCourante === true),
  )

  const listeCourantesSeulement = await appel(
    'GET',
    `/documents/${projetSoumis}?courantesSeulement=true&type=rapport`,
    { jeton: jetonEtu1 },
  )
  const courantes = (listeCourantesSeulement.data?.documents as { version: number }[]) ?? []
  verifier('filtre type + courantesSeulement renvoie une seule ligne', courantes.length === 1 && courantes[0]?.version === 2)

  console.log('\n=== Cloisonnement des rôles ===')
  const etu2VoitListe = await appel('GET', `/documents/${projetSoumis}`, { jeton: jetonEtu2 })
  verifier('un autre étudiant ne peut pas lister ces documents', etu2VoitListe.statut === 403)

  const enc2VoitListe = await appel('GET', `/documents/${projetSoumis}`, { jeton: jetonEnc2 })
  verifier('un encadrant non assigné ne peut pas lister ces documents', enc2VoitListe.statut === 403)

  const enc1VoitListe = await appel('GET', `/documents/${projetSoumis}`, { jeton: jetonEnc1 })
  verifier('l’encadrant assigné peut lister ces documents', enc1VoitListe.statut === 200)

  const encEssaieUpload = await appelMultipart(
    '/documents',
    jetonEnc1,
    { projetId: projetSoumis, type: 'rapport' },
    { nomFichier: 'rapport.pdf', ...PDF },
  )
  verifier('un encadrant ne peut pas déposer de document', encEssaieUpload.statut === 403)

  console.log('\n=== Téléchargement ===')
  const idRapportCourant = ((listeCourantesSeulement.data?.documents as { id: string }[]) ?? [])[0]?.id
  verifier('id du document courant résolu', Boolean(idRapportCourant))

  const telechargementProprietaire = await fetch(`${BASE}/documents/${idRapportCourant}/telecharger`, {
    headers: { Authorization: `Bearer ${jetonEtu1}` },
  })
  verifier('l’étudiant propriétaire télécharge son rapport (200)', telechargementProprietaire.status === 200)

  const telechargementEncadrantAssigne = await fetch(`${BASE}/documents/${idRapportCourant}/telecharger`, {
    headers: { Authorization: `Bearer ${jetonEnc1}` },
  })
  verifier('l’encadrant assigné télécharge le rapport (200)', telechargementEncadrantAssigne.status === 200)

  const telechargementEncadrantNonAssigne = await fetch(`${BASE}/documents/${idRapportCourant}/telecharger`, {
    headers: { Authorization: `Bearer ${jetonEnc2}` },
  })
  verifier('un encadrant non assigné ne peut pas télécharger (403)', telechargementEncadrantNonAssigne.status === 403)

  const telechargementAutreEtudiant = await fetch(`${BASE}/documents/${idRapportCourant}/telecharger`, {
    headers: { Authorization: `Bearer ${jetonEtu2}` },
  })
  verifier('un autre étudiant ne peut pas télécharger (403)', telechargementAutreEtudiant.status === 403)

  const idCodeRepo = (codeRepo.data?.document as { id: string }).id
  const telechargementCodeRepo = await appel('GET', `/documents/${idCodeRepo}/telecharger`, { jeton: jetonEtu1 })
  verifier(
    'téléchargement refusé (400) pour un document code sans fichier (urlRepoGit)',
    telechargementCodeRepo.statut === 400,
  )

  console.log('\n=== Taille maximale ===')
  const gros = Buffer.alloc(21 * 1024 * 1024, 1)
  const uploadTropGros = await appelMultipart(
    '/documents',
    jetonEtu1,
    { projetId: projetSoumis, type: 'presentation' },
    { nomFichier: 'presentation.pdf', contenu: gros, type: 'application/pdf' },
  )
  verifier('fichier de plus de 20 Mo refusé (400)', uploadTropGros.statut === 400, uploadTropGros.error?.message)

  console.log('\n=== Formats bureautiques (Word / PowerPoint) ===')
  const rapportEnDocx = await appelMultipart(
    '/documents',
    jetonEtu1,
    { projetId: projetSoumis, type: 'rapport' },
    { nomFichier: 'rapport.docx', ...DOCX },
  )
  verifier('rapport accepté en .docx (201)', rapportEnDocx.statut === 201, rapportEnDocx.error?.message)

  const presentationEnPptx = await appelMultipart(
    '/documents',
    jetonEtu1,
    { projetId: projetSoumis, type: 'presentation' },
    { nomFichier: 'presentation.pptx', ...PPTX },
  )
  verifier('présentation acceptée en .pptx (201)', presentationEnPptx.statut === 201, presentationEnPptx.error?.message)

  const codeEnDocxRefuse = await appelMultipart(
    '/documents',
    jetonEtu1,
    { projetId: projetSoumis, type: 'code' },
    { nomFichier: 'code.docx', ...DOCX },
  )
  verifier('code en .docx toujours refusé (400)', codeEnDocxRefuse.statut === 400, codeEnDocxRefuse.error?.message)

  console.log(
    echecs === 0 ? '\nTous les critères de la Phase 5 sont validés.' : `\n${echecs} vérification(s) en échec.`,
  )
  process.exit(echecs === 0 ? 0 : 1)
}

void main()
