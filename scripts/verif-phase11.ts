/**
 * Vérification des critères de validation de la Phase 11 (réunions).
 * Lancer le backend, puis : npx tsx scripts/verif-phase11.ts
 *
 * Le planificateur de rappels est testé en appelant directement
 * `executerRappels()` : le script partage la base du serveur, ce qui permet
 * de prouver l'envoi unique sans attendre le balayage périodique.
 */
import { execSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { prisma } from '../src/config/prisma'
import { executerRappels } from '../src/services/rappel-reunion.service'

const BASE = 'http://localhost:5000/api'
const CHEMIN_PSQL = 'C:/Program Files/PostgreSQL/18/bin/psql.exe'
const CHEMIN_SQL_TEMP =
  'C:/Users/ThinkPad/AppData/Local/Temp/claude/c--Users-ThinkPad-Desktop-pfe-project/89ef23c0-efa1-4cc6-a6da-6c53a2809a18/scratchpad/normaliser-mdp-phase11.sql'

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
  "Ce projet vise à concevoir une plateforme web de suivi des projets de fin d'études, avec messagerie, réunions de suivi et assistance par IA pour la revue de code."

const dansHeures = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString()

async function main() {
  const suffixe = Date.now().toString().slice(-6)
  const jetonAdmin = await connexion('admin.scripts@pfe.local')

  console.log('\n=== Préparation : comptes, affectation, projet ===')
  const etu1 = await creerUtilisateur(jetonAdmin, `reu.etu1.${suffixe}@pfe.local`, 'Réu Étudiant Un', 'etudiant')
  await creerUtilisateur(jetonAdmin, `reu.etu2.${suffixe}@pfe.local`, 'Réu Étudiant Deux', 'etudiant')
  const enc1 = await creerUtilisateur(jetonAdmin, `reu.enc1.${suffixe}@pfe.local`, 'Réu Encadrant Un', 'encadrant')
  await creerUtilisateur(jetonAdmin, `reu.enc2.${suffixe}@pfe.local`, 'Réu Encadrant Deux', 'encadrant')

  normaliserMotsDePasse([
    `reu.etu1.${suffixe}@pfe.local`,
    `reu.etu2.${suffixe}@pfe.local`,
    `reu.enc1.${suffixe}@pfe.local`,
    `reu.enc2.${suffixe}@pfe.local`,
  ])

  await appel('POST', '/affectations', {
    jeton: jetonAdmin,
    corps: { etudiantId: etu1, encadrantId: enc1, anneeAcademique: '2025-2026' },
  })

  const jetonEtu1 = await connexion(`reu.etu1.${suffixe}@pfe.local`)
  const jetonEtu2 = await connexion(`reu.etu2.${suffixe}@pfe.local`)
  const jetonEnc1 = await connexion(`reu.enc1.${suffixe}@pfe.local`)
  const jetonEnc2 = await connexion(`reu.enc2.${suffixe}@pfe.local`)

  const soumission = await appel('POST', '/projets', {
    jeton: jetonEtu1,
    corps: { titre: 'Projet avec réunions', description: DESCRIPTION_VALIDE, type: 'pfe' },
  })
  const projetId = (soumission.data?.projet as { id: string }).id

  console.log('\n=== Planification ===')
  const parEtudiant = await appel('POST', '/reunions', {
    jeton: jetonEtu1,
    corps: {
      projetId,
      titre: 'Point d’avancement mensuel',
      lienVisio: 'https://meet.google.com/abc-defg-hij',
      dateHeure: dansHeures(48),
    },
  })
  verifier('l’étudiant planifie une réunion (201)', parEtudiant.statut === 201, parEtudiant.error?.message)
  const reunionEtudiant = parEtudiant.data?.reunion as { id: string; statut: string; lienVisio: string }
  verifier('statut initial = planifiee', reunionEtudiant?.statut === 'planifiee')

  const parEncadrant = await appel('POST', '/reunions', {
    jeton: jetonEnc1,
    corps: {
      projetId,
      titre: 'Revue de code',
      lienVisio: 'https://zoom.us/j/123456789',
      dateHeure: dansHeures(72),
    },
  })
  verifier('l’encadrant planifie aussi (201)', parEncadrant.statut === 201)

  console.log('\n=== Validation des entrées ===')
  const datePassee = await appel('POST', '/reunions', {
    jeton: jetonEtu1,
    corps: {
      projetId,
      titre: 'Réunion dans le passé',
      lienVisio: 'https://meet.google.com/xyz',
      dateHeure: dansHeures(-2),
    },
  })
  verifier('une date passée est refusée (400)', datePassee.statut === 400, datePassee.error?.message)

  const lienDangereux = await appel('POST', '/reunions', {
    jeton: jetonEtu1,
    corps: {
      projetId,
      titre: 'Lien piégé',
      lienVisio: 'javascript:alert(1)',
      dateHeure: dansHeures(24),
    },
  })
  verifier('un lien non http(s) est refusé (400)', lienDangereux.statut === 400)

  console.log('\n=== Cloisonnement ===')
  const intrusEtudiant = await appel('POST', '/reunions', {
    jeton: jetonEtu2,
    corps: {
      projetId,
      titre: 'Intrusion',
      lienVisio: 'https://meet.google.com/nope',
      dateHeure: dansHeures(24),
    },
  })
  verifier('un étudiant étranger ne peut pas planifier (403)', intrusEtudiant.statut === 403)

  const intrusEncadrant = await appel('POST', '/reunions', {
    jeton: jetonEnc2,
    corps: {
      projetId,
      titre: 'Intrusion',
      lienVisio: 'https://meet.google.com/nope',
      dateHeure: dansHeures(24),
    },
  })
  verifier('un encadrant non assigné ne peut pas planifier (403)', intrusEncadrant.statut === 403)

  const adminPlanifie = await appel('POST', '/reunions', {
    jeton: jetonAdmin,
    corps: {
      projetId,
      titre: 'L’admin s’invite',
      lienVisio: 'https://meet.google.com/nope',
      dateHeure: dansHeures(24),
    },
  })
  verifier('l’administration ne planifie pas (403)', adminPlanifie.statut === 403)

  console.log('\n=== Visibilité des deux côtés ===')
  const vueEtudiant = await appel('GET', `/reunions/${projetId}`, { jeton: jetonEtu1 })
  const vueEncadrant = await appel('GET', `/reunions/${projetId}`, { jeton: jetonEnc1 })
  const aVenirEtu = (vueEtudiant.data?.aVenir as { id: string; lienVisio: string }[]) ?? []
  const aVenirEnc = (vueEncadrant.data?.aVenir as { id: string; lienVisio: string }[]) ?? []

  verifier('l’étudiant voit les 2 réunions à venir', aVenirEtu.length === 2, `${aVenirEtu.length}`)
  verifier('l’encadrant voit les mêmes', aVenirEnc.length === 2, `${aVenirEnc.length}`)
  verifier(
    'le lien de visio est identique des deux côtés',
    aVenirEtu[0]?.lienVisio === aVenirEnc[0]?.lienVisio,
  )
  verifier('les réunions à venir sont triées par date croissante', aVenirEtu[0]?.id === reunionEtudiant.id)

  const vueAdmin = await appel('GET', `/reunions/${projetId}`, { jeton: jetonAdmin })
  verifier('l’administration consulte en lecture seule (200)', vueAdmin.statut === 200)
  const vueIntrus = await appel('GET', `/reunions/${projetId}`, { jeton: jetonEtu2 })
  verifier('un étranger ne consulte pas (403)', vueIntrus.statut === 403)

  console.log('\n=== Annulation ===')
  const annulationIntrus = await appel('PATCH', `/reunions/${reunionEtudiant.id}/annuler`, {
    jeton: jetonEtu2,
  })
  verifier('un étranger ne peut pas annuler (403)', annulationIntrus.statut === 403)

  // Réunion créée par l'étudiant, annulée par l'encadrant : le spec exige que
  // l'autre partie puisse annuler, pas seulement le créateur.
  const annulationParAutre = await appel('PATCH', `/reunions/${reunionEtudiant.id}/annuler`, {
    jeton: jetonEnc1,
  })
  verifier(
    'l’autre partie (non créatrice) peut annuler (200)',
    annulationParAutre.statut === 200,
    annulationParAutre.error?.message,
  )
  verifier(
    'statut = annulee',
    (annulationParAutre.data?.reunion as { statut: string })?.statut === 'annulee',
  )

  const doubleAnnulation = await appel('PATCH', `/reunions/${reunionEtudiant.id}/annuler`, {
    jeton: jetonEnc1,
  })
  verifier('une réunion déjà annulée ne se réannule pas (409)', doubleAnnulation.statut === 409)

  const apresAnnulation = await appel('GET', `/reunions/${projetId}`, { jeton: jetonEtu1 })
  const aVenirApres = (apresAnnulation.data?.aVenir as unknown[]) ?? []
  const passeesApres = (apresAnnulation.data?.passees as { id: string }[]) ?? []
  verifier('la réunion annulée sort des « à venir »', aVenirApres.length === 1)
  verifier(
    'et reste consultable en historique',
    passeesApres.some((r) => r.id === reunionEtudiant.id),
  )

  console.log('\n=== Rappel automatique : envoi unique ===')
  // Réunion dans 20 min : à l'intérieur de la fenêtre de rappel (30 min).
  const dansLaFenetre = await appel('POST', '/reunions', {
    jeton: jetonEtu1,
    corps: {
      projetId,
      titre: 'Réunion imminente',
      lienVisio: 'https://teams.microsoft.com/l/meetup-join/xyz',
      dateHeure: new Date(Date.now() + 20 * 60_000).toISOString(),
    },
  })
  const reunionImminente = (dansLaFenetre.data?.reunion as { id: string }).id

  const notifsAvant = await compterNotifications(etu1, 'reunion_rappel')
  const premier = await executerRappels()
  verifier('le premier balayage envoie le rappel', premier >= 1, `${premier} réunion(s)`)

  const notifsApres = await compterNotifications(etu1, 'reunion_rappel')
  verifier(
    'l’étudiant reçoit bien une notification de rappel',
    notifsApres === notifsAvant + 1,
    `${notifsAvant} → ${notifsApres}`,
  )

  const second = await executerRappels()
  verifier('le second balayage ne renvoie rien (rappel unique)', second === 0, `${second} réunion(s)`)
  const notifsFinales = await compterNotifications(etu1, 'reunion_rappel')
  verifier('aucune notification de rappel en double', notifsFinales === notifsApres)

  const drapeau = await prisma.reunion.findUnique({
    where: { id: reunionImminente },
    select: { rappelEnvoye: true },
  })
  verifier('rappelEnvoye est passé à true', drapeau?.rappelEnvoye === true)

  console.log('\n=== Rappel : hors fenêtre ===')
  // Réunion dans 5 h : trop loin, aucun rappel ne doit partir maintenant.
  await appel('POST', '/reunions', {
    jeton: jetonEtu1,
    corps: {
      projetId,
      titre: 'Réunion lointaine',
      lienVisio: 'https://meet.google.com/loin',
      dateHeure: dansHeures(5),
    },
  })
  const troisieme = await executerRappels()
  verifier('une réunion hors fenêtre n’est pas rappelée', troisieme === 0, `${troisieme} réunion(s)`)

  // Une réunion annulée ne doit jamais déclencher de rappel, même imminente.
  const imminenteAnnulee = await appel('POST', '/reunions', {
    jeton: jetonEtu1,
    corps: {
      projetId,
      titre: 'Imminente puis annulée',
      lienVisio: 'https://meet.google.com/annulee',
      dateHeure: new Date(Date.now() + 15 * 60_000).toISOString(),
    },
  })
  await appel('PATCH', `/reunions/${(imminenteAnnulee.data?.reunion as { id: string }).id}/annuler`, {
    jeton: jetonEtu1,
  })
  const quatrieme = await executerRappels()
  verifier('une réunion annulée n’est pas rappelée', quatrieme === 0, `${quatrieme} réunion(s)`)

  console.log(
    echecs === 0 ? '\nTous les critères de la Phase 11 sont validés.' : `\n${echecs} vérification(s) en échec.`,
  )
  await prisma.$disconnect()
  process.exit(echecs === 0 ? 0 : 1)
}

function compterNotifications(utilisateurId: string, type: 'reunion_rappel') {
  return prisma.notification.count({ where: { utilisateurId, type } })
}

void main()
