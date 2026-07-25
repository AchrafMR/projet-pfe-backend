/**
 * Vérification des critères de validation de la Phase 8 (communication).
 * Lancer le backend, puis : npx tsx scripts/verif-phase8.ts
 *
 * Couvre le REST (messages, notifications, autorisation) et le temps réel
 * (handshake JWT, rooms, réception effective des événements) avec de vrais
 * clients socket.io.
 */
import { execSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { io as creerSocket, type Socket } from 'socket.io-client'

const BASE = 'http://localhost:5000/api'
const BASE_SOCKET = 'http://localhost:5000'
const CHEMIN_PSQL = 'C:/Program Files/PostgreSQL/18/bin/psql.exe'
const CHEMIN_SQL_TEMP =
  'C:/Users/ThinkPad/AppData/Local/Temp/claude/c--Users-ThinkPad-Desktop-pfe-project/89ef23c0-efa1-4cc6-a6da-6c53a2809a18/scratchpad/normaliser-mdp-phase8.sql'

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

async function connexion(email: string) {
  const r = await appel('POST', '/auth/connexion', { corps: { email, motDePasse: 'Password123' } })
  return (r.data as { accessToken: string }).accessToken
}

async function creerUtilisateur(jetonAdmin: string, email: string, nomComplet: string, role: 'etudiant' | 'encadrant') {
  const r = await appel('POST', '/utilisateurs', { jeton: jetonAdmin, corps: { email, nomComplet, role } })
  return (r.data!.utilisateur as { id: string }).id
}

/** Connexion socket ; résout avec le socket connecté ou l'erreur de handshake. */
function connecterSocket(token?: string): Promise<{ socket: Socket | null; erreur: string | null }> {
  return new Promise((resolve) => {
    const socket = creerSocket(BASE_SOCKET, {
      auth: token ? { token } : {},
      transports: ['websocket'],
      reconnection: false,
      timeout: 5000,
    })
    socket.on('connect', () => resolve({ socket, erreur: null }))
    socket.on('connect_error', (err) => {
      socket.disconnect()
      resolve({ socket: null, erreur: err.message })
    })
  })
}

function rejoindreProjet(socket: Socket, projetId: string): Promise<boolean> {
  return new Promise((resolve) => {
    const garde = setTimeout(() => resolve(false), 3000)
    socket.emit('rejoindre:projet', projetId, (ok: boolean) => {
      clearTimeout(garde)
      resolve(ok)
    })
  })
}

/** Attend un événement précis, ou `null` après `delaiMs`. */
function attendreEvenement<T>(socket: Socket, evenement: string, delaiMs = 4000): Promise<T | null> {
  return new Promise((resolve) => {
    const garde = setTimeout(() => {
      socket.off(evenement, handler)
      resolve(null)
    }, delaiMs)
    const handler = (donnees: T) => {
      clearTimeout(garde)
      resolve(donnees)
    }
    socket.once(evenement, handler)
  })
}

const DESCRIPTION_VALIDE =
  "Ce projet vise à concevoir une plateforme web permettant de centraliser le suivi des projets de fin d'études, avec un module de messagerie temps réel, un tableau de bord et une assistance par IA."

async function main() {
  const suffixe = Date.now().toString().slice(-6)
  const jetonAdmin = await connexion('admin.scripts@pfe.local')

  console.log('\n=== Préparation : comptes, affectation, projet ===')
  const etu1 = await creerUtilisateur(jetonAdmin, `com.etu1.${suffixe}@pfe.local`, 'Com Étudiant Un', 'etudiant')
  await creerUtilisateur(jetonAdmin, `com.etu2.${suffixe}@pfe.local`, 'Com Étudiant Deux', 'etudiant')
  const enc1 = await creerUtilisateur(jetonAdmin, `com.enc1.${suffixe}@pfe.local`, 'Com Encadrant Un', 'encadrant')
  await creerUtilisateur(jetonAdmin, `com.enc2.${suffixe}@pfe.local`, 'Com Encadrant Deux', 'encadrant')

  normaliserMotsDePasse([
    `com.etu1.${suffixe}@pfe.local`,
    `com.etu2.${suffixe}@pfe.local`,
    `com.enc1.${suffixe}@pfe.local`,
    `com.enc2.${suffixe}@pfe.local`,
  ])

  await appel('POST', '/affectations', {
    jeton: jetonAdmin,
    corps: { etudiantId: etu1, encadrantId: enc1, anneeAcademique: '2025-2026' },
  })

  const jetonEtu1 = await connexion(`com.etu1.${suffixe}@pfe.local`)
  const jetonEtu2 = await connexion(`com.etu2.${suffixe}@pfe.local`)
  const jetonEnc1 = await connexion(`com.enc1.${suffixe}@pfe.local`)
  const jetonEnc2 = await connexion(`com.enc2.${suffixe}@pfe.local`)

  const soumission = await appel('POST', '/projets', {
    jeton: jetonEtu1,
    corps: { titre: 'Projet à messagerie', description: DESCRIPTION_VALIDE, type: 'pfe' },
  })
  const projetId = (soumission.data?.projet as { id: string }).id

  console.log('\n=== Handshake Socket.io ===')
  const sansToken = await connecterSocket()
  verifier('connexion refusée sans token', sansToken.socket === null, sansToken.erreur ?? '')

  const mauvaisToken = await connecterSocket('jeton-falsifie')
  verifier('connexion refusée avec un token invalide', mauvaisToken.socket === null, mauvaisToken.erreur ?? '')

  const { socket: socketEtu1 } = await connecterSocket(jetonEtu1)
  verifier('connexion acceptée avec un token valide', socketEtu1 !== null)
  const { socket: socketEnc1 } = await connecterSocket(jetonEnc1)
  const { socket: socketEtu2 } = await connecterSocket(jetonEtu2)
  if (!socketEtu1 || !socketEnc1 || !socketEtu2) {
    console.error('Sockets indispensables non connectés — arrêt.')
    process.exit(1)
  }

  console.log('\n=== Rooms de conversation ===')
  verifier('l’étudiant porteur rejoint la room du projet', await rejoindreProjet(socketEtu1, projetId))
  verifier('l’encadrant assigné rejoint la room du projet', await rejoindreProjet(socketEnc1, projetId))
  verifier(
    'un étudiant étranger ne peut pas rejoindre la room',
    (await rejoindreProjet(socketEtu2, projetId)) === false,
  )

  console.log('\n=== Envoi de message + temps réel ===')
  const attenteMessage = attendreEvenement<{ contenu: string; expediteurId: string }>(socketEnc1, 'message:nouveau')
  const attenteNotification = attendreEvenement<{ type: string }>(socketEnc1, 'notification:nouvelle')
  const attenteChezIntrus = attendreEvenement<unknown>(socketEtu2, 'message:nouveau', 4500)

  const envoi = await appel('POST', '/messages', {
    jeton: jetonEtu1,
    corps: { projetId, contenu: 'Bonjour, pouvez-vous relire mon plan ?' },
  })
  verifier('message envoyé (201)', envoi.statut === 201, envoi.error?.message)
  const messageEnvoye = envoi.data?.message as { id: string; destinataireId: string }
  verifier('destinataire déduit du projet (encadrant)', messageEnvoye?.destinataireId === enc1)

  const recu = await attenteMessage
  verifier('le message arrive en temps réel chez l’encadrant', recu?.contenu === 'Bonjour, pouvez-vous relire mon plan ?')

  const notifTempsReel = await attenteNotification
  verifier('la notification nouveau_message arrive en temps réel', notifTempsReel?.type === 'nouveau_message')

  verifier('l’étudiant étranger ne reçoit rien', (await attenteChezIntrus) === null)

  console.log('\n=== Autorisation REST ===')
  const messageIntrus = await appel('POST', '/messages', {
    jeton: jetonEtu2,
    corps: { projetId, contenu: 'Je n’ai rien à faire ici.' },
  })
  verifier('un étudiant étranger ne peut pas écrire (403)', messageIntrus.statut === 403)

  const messageEncEtranger = await appel('POST', '/messages', {
    jeton: jetonEnc2,
    corps: { projetId, contenu: 'Moi non plus.' },
  })
  verifier('un encadrant non assigné ne peut pas écrire (403)', messageEncEtranger.statut === 403)

  const messageAdmin = await appel('POST', '/messages', {
    jeton: jetonAdmin,
    corps: { projetId, contenu: 'L’administration observe.' },
  })
  verifier('l’admin est en lecture seule sur la conversation (403)', messageAdmin.statut === 403)

  const historiqueEnc = await appel('GET', `/messages/${projetId}`, { jeton: jetonEnc1 })
  verifier(
    'l’encadrant assigné lit l’historique',
    historiqueEnc.statut === 200 && (historiqueEnc.data?.messages as unknown[]).length === 1,
  )
  const historiqueAdmin = await appel('GET', `/messages/${projetId}`, { jeton: jetonAdmin })
  verifier('l’admin lit l’historique (lecture seule)', historiqueAdmin.statut === 200)
  const historiqueIntrus = await appel('GET', `/messages/${projetId}`, { jeton: jetonEtu2 })
  verifier('un étranger ne lit pas l’historique (403)', historiqueIntrus.statut === 403)

  console.log('\n=== Lu / non-lus ===')
  const luParExpediteur = await appel('PATCH', `/messages/${messageEnvoye.id}/lu`, { jeton: jetonEtu1 })
  verifier('l’expéditeur ne peut pas marquer lu à la place du destinataire (403)', luParExpediteur.statut === 403)

  const nonLusAvant = await appel('GET', '/messages/non-lus', { jeton: jetonEnc1 })
  verifier('compteur non-lus = 1 pour l’encadrant', (nonLusAvant.data as { total: number })?.total === 1)

  const toutLu = await appel('PATCH', `/messages/${projetId}/tous-lus`, { jeton: jetonEnc1 })
  verifier('conversation marquée lue', toutLu.statut === 200)
  const nonLusApres = await appel('GET', '/messages/non-lus', { jeton: jetonEnc1 })
  verifier('compteur non-lus retombe à 0', (nonLusApres.data as { total: number })?.total === 0)

  console.log('\n=== Notifications sur événements métier ===')
  const attenteNotifStatut = attendreEvenement<{ type: string; contenu: string }>(socketEtu1, 'notification:nouvelle')
  await appel('PATCH', `/projets/${projetId}/statut`, { jeton: jetonEnc1, corps: { statut: 'valide' } })
  const notifStatut = await attenteNotifStatut
  verifier(
    'notification changement_statut poussée en temps réel à l’étudiant',
    notifStatut?.type === 'changement_statut',
    notifStatut?.contenu,
  )

  const notifsEtu1 = await appel('GET', '/notifications/moi', { jeton: jetonEtu1 })
  const listeNotifs = (notifsEtu1.data?.notifications as { id: string; type: string; estLue: boolean }[]) ?? []
  verifier(
    'la notification changement_statut est persistée',
    listeNotifs.some((n) => n.type === 'changement_statut'),
  )
  verifier('compteur nonLues > 0', ((notifsEtu1.data as { nonLues: number })?.nonLues ?? 0) > 0)

  const notifEtrangere = listeNotifs[0]
  const marquerParAutrui = await appel('PATCH', `/notifications/${notifEtrangere.id}/lue`, { jeton: jetonEnc1 })
  verifier('marquer lue la notification d’autrui est refusé (403)', marquerParAutrui.statut === 403)

  const marquerToutes = await appel('PATCH', '/notifications/toutes-lues', { jeton: jetonEtu1 })
  verifier('toutes-lues acceptée', marquerToutes.statut === 200)
  const notifsApres = await appel('GET', '/notifications/moi', { jeton: jetonEtu1 })
  verifier('nonLues retombe à 0', (notifsApres.data as { nonLues: number })?.nonLues === 0)

  socketEtu1.disconnect()
  socketEnc1.disconnect()
  socketEtu2.disconnect()

  console.log(
    echecs === 0 ? '\nTous les critères de la Phase 8 sont validés.' : `\n${echecs} vérification(s) en échec.`,
  )
  process.exit(echecs === 0 ? 0 : 1)
}

void main()
