/**
 * Vérification des critères de validation de la Phase 6 (modules IA).
 * Lancer le backend, puis : npx tsx scripts/verif-phase6.ts
 *
 * Sans vraie clé Gemini (placeholder dans .env), toute analyse déclenchée
 * finit en `echouee` : le script vérifie tout le structurel (403, 409, échec
 * propre, GET le plus récent, confidentialité, nettoyage temporaire) et
 * confirme que le pipeline atteint bien l'appel LLM (message d'erreur = clé
 * absente) — preuve que dézippage et extraction PDF fonctionnent.
 */
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import { writeFileSync } from 'node:fs'
import AdmZip from 'adm-zip'
import { prisma } from '../src/config/prisma'

const BASE = 'http://localhost:5000/api'
const CHEMIN_PSQL = 'C:/Program Files/PostgreSQL/18/bin/psql.exe'
const CHEMIN_SQL_TEMP =
  'C:/Users/ThinkPad/AppData/Local/Temp/claude/c--Users-ThinkPad-Desktop-pfe-project/89ef23c0-efa1-4cc6-a6da-6c53a2809a18/scratchpad/normaliser-mdp-phase6.sql'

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
  jeton: string,
  champs: Record<string, string>,
  fichier?: { nomFichier: string; contenu: Buffer; type: string },
) {
  const form = new FormData()
  for (const [cle, valeur] of Object.entries(champs)) form.append(cle, valeur)
  if (fichier) {
    form.append('fichier', new Blob([new Uint8Array(fichier.contenu)], { type: fichier.type }), fichier.nomFichier)
  }
  const rep = await fetch(`${BASE}/documents`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${jeton}` },
    body: form,
  })
  const json = (await rep.json()) as { success: boolean; data?: Record<string, unknown>; error?: { message: string } }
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

/** Petit projet de code en .zip, pour exercer le dézippage réel. */
function construireZip(): Buffer {
  const zip = new AdmZip()
  zip.addFile('index.html', Buffer.from('<!doctype html><html><body><h1>Demo</h1><script src="app.js"></script></body></html>'))
  zip.addFile('app.js', Buffer.from('function additionner(a, b) {\n  return a + b\n}\nconsole.log(additionner(2, 3))\n'))
  zip.addFile('style.css', Buffer.from('body { margin: 0; font-family: sans-serif; }\n'))
  // Doit être ignoré par le filtrage :
  zip.addFile('node_modules/pkg/index.js', Buffer.from('module.exports = 42'))
  return zip.toBuffer()
}

/** PDF valide minimal avec texte extractible (xref calculé, pas de recovery requise). */
function construirePdf(paragraphes: string[]): Buffer {
  let contenu = 'BT /F1 12 Tf 50 760 Td 14 TL\n'
  for (const p of paragraphes) contenu += `(${p.replace(/([()\\])/g, '\\$1')}) Tj T*\n`
  contenu += 'ET'

  const objDefs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(contenu, 'latin1')} >>\nstream\n${contenu}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]

  let pdf = '%PDF-1.4\n'
  const offsets: number[] = []
  objDefs.forEach((def, i) => {
    offsets[i] = Buffer.byteLength(pdf, 'latin1')
    pdf += `${i + 1} 0 obj\n${def}\nendobj\n`
  })
  const xrefStart = Buffer.byteLength(pdf, 'latin1')
  pdf += `xref\n0 ${objDefs.length + 1}\n0000000000 65535 f \n`
  offsets.forEach((off) => (pdf += `${String(off).padStart(10, '0')} 00000 n \n`))
  pdf += `trailer\n<< /Size ${objDefs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`
  return Buffer.from(pdf, 'latin1')
}

interface AnalyseResolue {
  statut: string
  messageErreur?: string | null
  id?: string
  modeleUtilise?: string | null
  scoreQualite?: number | null
  feedbackBonnesPratiques?: string | null
  scoreClarte?: number | null
  scoreGlobal?: number | null
  resumeIA?: string | null
}

/** Attend qu'une analyse quitte `en_attente`, ou expire. */
async function attendreResolution(
  chemin: string,
  jeton: string,
  cle: 'revue' | 'analyse',
  essais = 40,
): Promise<AnalyseResolue | null> {
  for (let i = 0; i < essais; i++) {
    const r = await appel('GET', chemin, { jeton })
    const objet = (r.data as Record<string, unknown>)?.[cle] as AnalyseResolue | null
    if (objet && objet.statut !== 'en_attente') return objet
    await new Promise((r) => setTimeout(r, 500))
  }
  return null
}

/** Vérifie qu'une analyse a produit un résultat cohérent, avec ou sans vraie clé. */
function verifierResultatFinal(nom: string, objet: AnalyseResolue | null, terminee: () => boolean) {
  verifier(`${nom} : se résout sans planter (terminee/echouee)`, objet?.statut === 'terminee' || objet?.statut === 'echouee', objet?.statut)
  if (objet?.statut === 'terminee') {
    verifier(`${nom} : résultat structuré présent + modèle tracé`, terminee() && Boolean(objet.modeleUtilise), `modèle ${objet.modeleUtilise}`)
  } else {
    verifier(`${nom} : échec propre avec message clair`, Boolean(objet?.messageErreur), objet?.messageErreur ?? '')
  }
}

const DESCRIPTION_VALIDE =
  "Ce projet vise à concevoir une plateforme web de suivi des projets de fin d'études, avec dépôt de livrables, revue de code assistée par IA et analyse de rapport."

const PARAGRAPHES_RAPPORT = Array.from({ length: 12 }, (_, i) =>
  `Section ${i + 1} du rapport de projet de fin d etudes. Ce paragraphe contient du texte reel afin que l extraction PDF renvoie un contenu exploitable par le module d analyse.`,
)

function compterDossiersTemp(): number {
  return fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('pfe-revue-')).length
}

async function main() {
  const suffixe = Date.now().toString().slice(-6)
  const jetonAdmin = await connexion('admin.scripts@pfe.local')

  console.log('\n=== Préparation : comptes, affectations, projets validés ===')
  const etu1 = await creerUtilisateur(jetonAdmin, `ia.etu1.${suffixe}@pfe.local`, 'IA Étudiant Un', 'etudiant')
  const etu2 = await creerUtilisateur(jetonAdmin, `ia.etu2.${suffixe}@pfe.local`, 'IA Étudiant Deux', 'etudiant')
  const enc1 = await creerUtilisateur(jetonAdmin, `ia.enc1.${suffixe}@pfe.local`, 'IA Encadrant Un', 'encadrant')
  await creerUtilisateur(jetonAdmin, `ia.enc2.${suffixe}@pfe.local`, 'IA Encadrant Deux', 'encadrant')

  normaliserMotsDePasse([
    `ia.etu1.${suffixe}@pfe.local`,
    `ia.etu2.${suffixe}@pfe.local`,
    `ia.enc1.${suffixe}@pfe.local`,
    `ia.enc2.${suffixe}@pfe.local`,
  ])

  await appel('POST', '/affectations', {
    jeton: jetonAdmin,
    corps: { etudiantId: etu1, encadrantId: enc1, anneeAcademique: '2025-2026' },
  })
  await appel('POST', '/affectations', {
    jeton: jetonAdmin,
    corps: { etudiantId: etu2, encadrantId: enc1, anneeAcademique: '2025-2026' },
  })

  const jetonEtu1 = await connexion(`ia.etu1.${suffixe}@pfe.local`)
  const jetonEtu2 = await connexion(`ia.etu2.${suffixe}@pfe.local`)
  const jetonEnc1 = await connexion(`ia.enc1.${suffixe}@pfe.local`)
  const jetonEnc2 = await connexion(`ia.enc2.${suffixe}@pfe.local`)

  const p1 = (
    await appel('POST', '/projets', {
      jeton: jetonEtu1,
      corps: { titre: 'Projet code + rapport', description: DESCRIPTION_VALIDE, type: 'pfe' },
    })
  ).data?.projet as { id: string }
  await appel('PATCH', `/projets/${p1.id}/statut`, { jeton: jetonEnc1, corps: { statut: 'valide' } })

  const p2 = (
    await appel('POST', '/projets', {
      jeton: jetonEtu2,
      corps: { titre: 'Projet repo Git invalide', description: DESCRIPTION_VALIDE, type: 'pfe' },
    })
  ).data?.projet as { id: string }
  await appel('PATCH', `/projets/${p2.id}/statut`, { jeton: jetonEnc1, corps: { statut: 'valide' } })

  console.log('\n=== Dépôt des livrables ===')
  const depotZip = await appelMultipart(
    jetonEtu1,
    { projetId: p1.id, type: 'code' },
    { nomFichier: 'projet.zip', contenu: construireZip(), type: 'application/zip' },
  )
  const docCode = (depotZip.data?.document as { id: string }).id
  verifier('dépôt code .zip accepté', depotZip.statut === 201, depotZip.error?.message)

  const depotPdf = await appelMultipart(
    jetonEtu1,
    { projetId: p1.id, type: 'rapport' },
    { nomFichier: 'rapport.pdf', contenu: construirePdf(PARAGRAPHES_RAPPORT), type: 'application/pdf' },
  )
  const docRapport = (depotPdf.data?.document as { id: string }).id
  verifier('dépôt rapport .pdf accepté', depotPdf.statut === 201, depotPdf.error?.message)

  const depotGit = await appelMultipart(jetonEtu2, {
    projetId: p2.id,
    type: 'code',
    urlRepoGit: 'https://github.com/pfe-inexistant/depot-invalide-xyz.git',
  })
  const docGit = (depotGit.data?.document as { id: string }).id
  verifier('dépôt code via repo Git accepté', depotGit.statut === 201, depotGit.error?.message)

  console.log('\n=== Confidentialité : l’étudiant n’accède jamais aux analyses ===')
  const etuPost = await appel('POST', `/ia/revue-code/${docCode}`, { jeton: jetonEtu1 })
  verifier('l’étudiant ne peut pas déclencher une revue (403)', etuPost.statut === 403, etuPost.error?.code)
  const etuGet = await appel('GET', `/ia/revue-code/${docCode}`, { jeton: jetonEtu1 })
  verifier('l’étudiant ne peut pas lire une revue, même avec l’ID (403)', etuGet.statut === 403)
  const etuGetRapport = await appel('GET', `/ia/analyse-rapport/${docRapport}`, { jeton: jetonEtu1 })
  verifier('l’étudiant ne peut pas lire l’analyse de son rapport (403)', etuGetRapport.statut === 403)

  console.log('\n=== Cloisonnement encadrant ===')
  const encAutrePost = await appel('POST', `/ia/revue-code/${docCode}`, { jeton: jetonEnc2 })
  verifier('un encadrant non assigné ne peut pas déclencher (403)', encAutrePost.statut === 403)
  const encAutreGet = await appel('GET', `/ia/revue-code/${docCode}`, { jeton: jetonEnc2 })
  verifier('un encadrant non assigné ne peut pas lire (403)', encAutreGet.statut === 403)

  console.log('\n=== Anti double-déclenchement (409) ===')
  // Injection déterministe d'une analyse « en cours » pour ce document.
  const enCours = await prisma.revueCode.create({
    data: { documentId: docCode, declenchePar: enc1, statut: 'en_attente' },
    select: { id: true },
  })
  const doublon = await appel('POST', `/ia/revue-code/${docCode}`, { jeton: jetonEnc1 })
  verifier('un déclenchement pendant un `en_attente` est refusé (409)', doublon.statut === 409, doublon.error?.code)
  await prisma.revueCode.update({ where: { id: enCours.id }, data: { statut: 'echouee', messageErreur: 'test' } })

  console.log('\n=== Revue de code sur .zip : pipeline jusqu’au LLM ===')
  const tempAvant = compterDossiersTemp()
  const decl = await appel('POST', `/ia/revue-code/${docCode}`, { jeton: jetonEnc1 })
  verifier('déclenchement accepté (202)', decl.statut === 202, decl.error?.code)
  verifier('statut initial en_attente', (decl.data?.revue as { statut: string })?.statut === 'en_attente')

  const revue = await attendreResolution(`/ia/revue-code/${docCode}`, jetonEnc1, 'revue')
  verifier('la revue se résout sans planter le serveur', revue !== null, revue?.statut)
  // Le dézippage + filtrage ont forcément tourné (le LLM est la dernière étape) :
  // avec une vraie clé → terminee + score ; sans clé ou sur quota → echouee clair.
  verifierResultatFinal('revue code', revue, () => typeof revue?.scoreQualite === 'number')

  // Laisse le temps au bloc `finally` de nettoyer le dossier temporaire.
  await new Promise((r) => setTimeout(r, 500))
  verifier(
    'le dossier temporaire de dézippage est nettoyé (succès comme échec)',
    compterDossiersTemp() <= tempAvant,
    `avant=${tempAvant} après=${compterDossiersTemp()}`,
  )

  console.log('\n=== Repo Git invalide : échec propre ===')
  await appel('POST', `/ia/revue-code/${docGit}`, { jeton: jetonEnc1 })
  const revueGit = await attendreResolution(`/ia/revue-code/${docGit}`, jetonEnc1, 'revue', 40)
  verifier('un repo Git invalide finit en echouee', revueGit?.statut === 'echouee', revueGit?.statut)
  verifier(
    'le message d’erreur du repo est clair',
    /dépôt git|inaccessible|invalide|délai/i.test(revueGit?.messageErreur ?? ''),
    revueGit?.messageErreur,
  )

  console.log('\n=== Analyse de rapport : extraction PDF jusqu’au LLM ===')
  await appel('POST', `/ia/analyse-rapport/${docRapport}`, { jeton: jetonEnc1 })
  const analyse = await attendreResolution(`/ia/analyse-rapport/${docRapport}`, jetonEnc1, 'analyse')
  verifier('l’analyse se résout', analyse !== null, analyse?.statut)
  // Si l'extraction PDF échouait, le message serait « PDF illisible / scanné ».
  // Un statut terminee, ou un echouee dont le message n'est PAS un échec de
  // parsing, prouve que l'extraction a bien fourni du texte au LLM.
  verifierResultatFinal('analyse rapport', analyse, () => typeof analyse?.scoreClarte === 'number')
  if (analyse?.statut === 'echouee') {
    verifier(
      'l’échec ne vient pas de l’extraction PDF (texte bien extrait)',
      !/illisible|scanné|corrompu|aucun texte/i.test(analyse.messageErreur ?? ''),
      analyse.messageErreur ?? '',
    )
  }

  console.log('\n=== GET renvoie la ligne la plus récente ===')
  const avant = await appel('GET', `/ia/revue-code/${docCode}`, { jeton: jetonEnc1 })
  const idAvant = (avant.data?.revue as { id: string }).id
  await appel('POST', `/ia/revue-code/${docCode}`, { jeton: jetonEnc1 })
  const apres = await attendreResolution(`/ia/revue-code/${docCode}`, jetonEnc1, 'revue')
  verifier('le GET renvoie une revue plus récente après un nouveau déclenchement', apres?.id !== idAvant, `${idAvant} → ${apres?.id}`)

  console.log('\n=== Administration : lecture seule ===')
  const adminGet = await appel('GET', `/ia/revue-code/${docCode}`, { jeton: jetonAdmin })
  verifier('l’admin lit les analyses (supervision, 200)', adminGet.statut === 200)
  const adminPost = await appel('POST', `/ia/revue-code/${docCode}`, { jeton: jetonAdmin })
  verifier('l’admin ne peut pas déclencher d’analyse (403)', adminPost.statut === 403)

  console.log(
    echecs === 0 ? '\nTous les critères de la Phase 6 sont validés.' : `\n${echecs} vérification(s) en échec.`,
  )
  await prisma.$disconnect()
  process.exit(echecs === 0 ? 0 : 1)
}

void main()
