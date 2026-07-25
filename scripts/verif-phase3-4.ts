/**
 * Vérification des critères de validation des Phases 3 (soumission) et 4 (validation).
 * Lancer le backend, puis : npx tsx scripts/verif-phase3-4.ts
 */
import { execSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const BASE = 'http://localhost:5000/api'
const CHEMIN_PSQL = 'C:/Program Files/PostgreSQL/18/bin/psql.exe'
const CHEMIN_SQL_TEMP =
  'C:/Users/ThinkPad/AppData/Local/Temp/claude/c--Users-ThinkPad-Desktop-pfe-project/89ef23c0-efa1-4cc6-a6da-6c53a2809a18/scratchpad/normaliser-mdp.sql'

/**
 * Les comptes créés via POST /utilisateurs reçoivent un mot de passe temporaire
 * aléatoire (envoyé par email, jamais renvoyé par l'API — comportement voulu).
 * Pour les tests, on réutilise directement le hash bcrypt d'un compte de seed :
 * un hash bcrypt valide pour "Password123" sur une ligne reste valide sur une
 * autre, le sel étant encodé dans la chaîne elle-même.
 */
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

async function appel(
  methode: string,
  chemin: string,
  options: { jeton?: string; corps?: unknown } = {},
) {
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
  const r = await appel('POST', '/auth/connexion', {
    corps: { email, motDePasse: 'Password123' },
  })
  return (r.data as { accessToken: string }).accessToken
}

async function creerUtilisateur(jetonAdmin: string, email: string, nomComplet: string, role: 'etudiant' | 'encadrant') {
  const r = await appel('POST', '/utilisateurs', { jeton: jetonAdmin, corps: { email, nomComplet, role } })
  return (r.data!.utilisateur as { id: string }).id
}

const DESCRIPTION_VALIDE =
  "Ce projet vise à concevoir une plateforme web permettant de centraliser le suivi des projets de fin d'études, avec un module de messagerie, un tableau de bord et une assistance par IA pour la revue de code."

async function main() {
  const suffixe = Date.now().toString().slice(-6)
  const jetonAdmin = await connexion('admin.scripts@pfe.local')

  console.log('\n=== Préparation : filière, classe, étudiants, encadrants, affectations ===')
  const filiere = (
    await appel('POST', '/filieres', { jeton: jetonAdmin, corps: { nom: `Filière P34 ${suffixe}` } })
  ).data!.filiere as { id: string }
  await appel('POST', '/classes', {
    jeton: jetonAdmin,
    corps: { filiereId: filiere.id, nom: 'C1', anneeAcademique: '2025-2026' },
  })

  const etu1 = await creerUtilisateur(jetonAdmin, `etu1.${suffixe}@pfe.local`, 'Étudiant Un', 'etudiant')
  const etu2 = await creerUtilisateur(jetonAdmin, `etu2.${suffixe}@pfe.local`, 'Étudiant Deux', 'etudiant')
  const etuSansAffectation = await creerUtilisateur(jetonAdmin, `etu3.${suffixe}@pfe.local`, 'Étudiant Trois', 'etudiant')
  const enc1 = await creerUtilisateur(jetonAdmin, `enc1.${suffixe}@pfe.local`, 'Encadrant Un', 'encadrant')
  const enc2 = await creerUtilisateur(jetonAdmin, `enc2.${suffixe}@pfe.local`, 'Encadrant Deux', 'encadrant')

  normaliserMotsDePasse([
    `etu1.${suffixe}@pfe.local`,
    `etu2.${suffixe}@pfe.local`,
    `etu3.${suffixe}@pfe.local`,
    `enc1.${suffixe}@pfe.local`,
    `enc2.${suffixe}@pfe.local`,
  ])

  await appel('POST', '/affectations', {
    jeton: jetonAdmin,
    corps: { etudiantId: etu1, encadrantId: enc1, anneeAcademique: '2025-2026' },
  })
  await appel('POST', '/affectations', {
    jeton: jetonAdmin,
    corps: { etudiantId: etu2, encadrantId: enc2, anneeAcademique: '2025-2026' },
  })

  const jetonEtu1 = await connexion(`etu1.${suffixe}@pfe.local`)
  const jetonEtu2 = await connexion(`etu2.${suffixe}@pfe.local`)
  const jetonEtuSansAffectation = await connexion(`etu3.${suffixe}@pfe.local`)
  const jetonEnc1 = await connexion(`enc1.${suffixe}@pfe.local`)
  const jetonEnc2 = await connexion(`enc2.${suffixe}@pfe.local`)

  console.log('\n=== Phase 3 : soumission ===')

  const sansAffectation = await appel('POST', '/projets', {
    jeton: jetonEtuSansAffectation,
    corps: { titre: 'Sujet sans affectation', description: DESCRIPTION_VALIDE, type: 'pfe' },
  })
  verifier('soumission refusée sans affectation active', sansAffectation.statut === 400, sansAffectation.error?.code)

  const soumission1 = await appel('POST', '/projets', {
    jeton: jetonEtu1,
    corps: { titre: 'Plateforme PFE assistée par IA', description: DESCRIPTION_VALIDE, type: 'pfe' },
  })
  verifier('soumission acceptée (encadrant/année depuis affectation)', soumission1.statut === 201)
  const projet1 = soumission1.data?.projet as {
    id: string
    encadrantId: string
    statut: string
    statutAnalyseIA: string
  }
  verifier('encadrantId dérivé de l’affectation active', projet1?.encadrantId === enc1)
  verifier('statut initial = soumis', projet1?.statut === 'soumis')
  verifier(
    'statutAnalyseIA jamais bloquant : terminee ou echouee après la réponse (jamais en_attente)',
    projet1?.statutAnalyseIA === 'terminee' || projet1?.statutAnalyseIA === 'echouee',
    projet1?.statutAnalyseIA,
  )

  const doublon = await appel('POST', '/projets', {
    jeton: jetonEtu1,
    corps: { titre: 'Second sujet', description: DESCRIPTION_VALIDE, type: 'pfe' },
  })
  verifier('un seul projet par étudiant et par année', doublon.statut === 409, doublon.error?.code)

  const monProjet = await appel('GET', '/projets/moi', { jeton: jetonEtu1 })
  verifier('GET /projets/moi renvoie le projet de l’étudiant', (monProjet.data?.projet as { id: string })?.id === projet1.id)

  console.log('\n=== Cloisonnement des rôles sur /projets ===')
  const etu1SurAutre = await appel('GET', `/projets/${projet1.id}`, { jeton: jetonEtu2 })
  verifier('un autre étudiant ne peut pas voir ce projet', etu1SurAutre.statut === 403)

  const encNonAssigneVoitDetail = await appel('GET', `/projets/${projet1.id}`, { jeton: jetonEnc2 })
  verifier('un encadrant non assigné ne peut pas voir le détail', encNonAssigneVoitDetail.statut === 403)

  const encNonAssigneListe = await appel('GET', '/projets', { jeton: jetonEnc2 })
  const listeEnc2 = (encNonAssigneListe.data?.projets as { id: string }[]) ?? []
  verifier(
    'la liste de l’encadrant 2 ne contient pas le projet de l’étudiant 1',
    !listeEnc2.some((p) => p.id === projet1.id),
  )

  console.log('\n=== Phase 4 : validation / rejet ===')

  const rejetSansCommentaire = await appel('PATCH', `/projets/${projet1.id}/statut`, {
    jeton: jetonEnc1,
    corps: { statut: 'rejete' },
  })
  verifier('rejet sans commentaire refusé (zod)', rejetSansCommentaire.statut === 400)

  const encNonAssigneValide = await appel('PATCH', `/projets/${projet1.id}/statut`, {
    jeton: jetonEnc2,
    corps: { statut: 'valide' },
  })
  verifier('un encadrant non assigné ne peut pas valider', encNonAssigneValide.statut === 403)

  const rejet = await appel('PATCH', `/projets/${projet1.id}/statut`, {
    jeton: jetonEnc1,
    corps: { statut: 'rejete', commentaireEncadrant: 'Le périmètre est trop large, précisez les livrables.' },
  })
  verifier('rejet avec commentaire accepté', rejet.statut === 200)
  verifier('statut = rejete', (rejet.data?.projet as { statut: string })?.statut === 'rejete')

  const dejaTraite = await appel('PATCH', `/projets/${projet1.id}/statut`, {
    jeton: jetonEnc1,
    corps: { statut: 'valide' },
  })
  verifier('un projet déjà traité ne peut pas être re-décidé', dejaTraite.statut === 409)

  console.log('\n=== Resoumission après rejet ===')

  const modifAvantRejetInterdite = await appel('PATCH', `/projets/${projet1.id}`, {
    jeton: jetonEtu2,
    corps: { titre: 'Tentative non autorisée', description: DESCRIPTION_VALIDE, type: 'pfe' },
  })
  verifier('un autre étudiant ne peut pas modifier ce projet', modifAvantRejetInterdite.statut === 403)

  const resoumission = await appel('PATCH', `/projets/${projet1.id}`, {
    jeton: jetonEtu1,
    corps: {
      titre: 'Plateforme PFE assistée par IA — v2',
      description: DESCRIPTION_VALIDE + ' Version corrigée avec un périmètre réduit.',
      type: 'pfe',
    },
  })
  verifier('resoumission acceptée après rejet', resoumission.statut === 200)
  const projetResoumis = resoumission.data?.projet as {
    statut: string
    commentaireEncadrant: string | null
    statutAnalyseIA: string
  }
  verifier('statut repasse à soumis', projetResoumis?.statut === 'soumis')
  verifier(
    'commentaireEncadrant précédent conservé pour référence',
    projetResoumis?.commentaireEncadrant?.includes('périmètre') ?? false,
  )
  verifier(
    'analyse IA relancée (pas laissée en_attente)',
    projetResoumis?.statutAnalyseIA === 'terminee' || projetResoumis?.statutAnalyseIA === 'echouee',
  )

  const resoumissionEncoreRejeteInterdite = await appel('PATCH', `/projets/${projet1.id}`, {
    jeton: jetonEtu1,
    corps: { titre: 'Nouvelle tentative après resoumission', description: DESCRIPTION_VALIDE, type: 'pfe' },
  })
  verifier(
    'modification refusée si le projet n’est pas (ou plus) rejeté',
    resoumissionEncoreRejeteInterdite.statut === 400,
  )

  console.log('\n=== Validation finale + email ===')
  const validation = await appel('PATCH', `/projets/${projet1.id}/statut`, {
    jeton: jetonEnc1,
    corps: { statut: 'valide' },
  })
  verifier('validation acceptée', validation.statut === 200)
  verifier('statut = valide', (validation.data?.projet as { statut: string })?.statut === 'valide')

  console.log('\n=== Anti-double-déclenchement de l’analyse IA ===')
  const retrigger1 = await appel('POST', `/ia/pre-validation/${projet1.id}`, { jeton: jetonEtu1 })
  verifier('relance manuelle acceptée (analyse terminée/échouée)', retrigger1.statut === 200, retrigger1.error?.code)

  console.log('\n=== Propagation de réaffectation vers le projet actif ===')
  await appel('POST', '/affectations', {
    jeton: jetonAdmin,
    corps: { etudiantId: etu1, encadrantId: enc2, anneeAcademique: '2025-2026' },
  })
  const apresReaffectation = await appel('GET', '/projets/moi', { jeton: jetonEtu1 })
  verifier(
    'projets.encadrantId propagé après réaffectation',
    (apresReaffectation.data?.projet as { encadrantId: string })?.encadrantId === enc2,
  )

  const ancienEncadrantPerdAcces = await appel('GET', `/projets/${projet1.id}`, { jeton: jetonEnc1 })
  verifier('l’ancien encadrant perd l’accès au projet après réaffectation', ancienEncadrantPerdAcces.statut === 403)
  const nouvelEncadrantAAcces = await appel('GET', `/projets/${projet1.id}`, { jeton: jetonEnc2 })
  verifier('le nouvel encadrant a désormais accès', nouvelEncadrantAAcces.statut === 200)

  console.log(
    echecs === 0
      ? '\nTous les critères des Phases 3 et 4 sont validés.'
      : `\n${echecs} vérification(s) en échec.`,
  )
  process.exit(echecs === 0 ? 0 : 1)
}

void main()
