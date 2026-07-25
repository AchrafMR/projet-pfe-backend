import type { Server as HttpServer } from 'http'
import { Server as SocketServer, type Socket } from 'socket.io'
import { env } from '../config/env'
import { prisma } from '../config/prisma'
import { verifierAccessToken } from '../utils/jetons'
import type { JwtPayload } from '../types/api'

/**
 * Instance partagée, alimentée par `initSockets`. Les services émettent via les
 * helpers ci-dessous ; tant que le serveur n'est pas démarré (scripts, tests),
 * ils sont des no-op — une émission ne doit jamais faire échouer l'action métier.
 */
let io: SocketServer | null = null

const roomUtilisateur = (utilisateurId: string) => `utilisateur:${utilisateurId}`
const roomProjet = (projetId: string) => `projet:${projetId}`

/** Pousse un événement personnel (notifications). */
export function emettreVersUtilisateur(utilisateurId: string, evenement: string, donnees: unknown) {
  io?.to(roomUtilisateur(utilisateurId)).emit(evenement, donnees)
}

/** Pousse un événement à tous les participants connectés d'une conversation. */
export function emettreVersProjet(projetId: string, evenement: string, donnees: unknown) {
  io?.to(roomProjet(projetId)).emit(evenement, donnees)
}

/** L'utilisateur peut-il participer à la conversation de ce projet ? */
async function peutAccederAuProjet(utilisateur: JwtPayload, projetId: string): Promise<boolean> {
  if (utilisateur.role === 'administration') return true
  const projet = await prisma.projet.findUnique({
    where: { id: projetId },
    select: { etudiantId: true, encadrantId: true },
  })
  if (!projet) return false
  return projet.etudiantId === utilisateur.utilisateurId || projet.encadrantId === utilisateur.utilisateurId
}

export function initSockets(httpServer: HttpServer): SocketServer {
  io = new SocketServer(httpServer, {
    cors: {
      origin: env.CORS_ORIGIN,
      credentials: true,
    },
  })

  // Authentification au handshake : mêmes garanties que `verifierAuth` côté
  // HTTP (JWT valide + compte actif relu en base). Sans token valide, la
  // connexion est refusée avant tout échange d'événements.
  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token as string | undefined
    if (!token) return next(new Error('NON_AUTHENTIFIE'))

    let payload: JwtPayload
    try {
      payload = verifierAccessToken(token)
    } catch {
      return next(new Error('TOKEN_INVALIDE'))
    }

    const utilisateur = await prisma.user.findUnique({
      where: { id: payload.utilisateurId },
      select: { id: true, role: true, estActif: true },
    })
    if (!utilisateur?.estActif) return next(new Error('COMPTE_DESACTIVE'))

    socket.data.utilisateur = { utilisateurId: utilisateur.id, role: utilisateur.role } satisfies JwtPayload
    return next()
  })

  io.on('connection', (socket: Socket) => {
    const utilisateur = socket.data.utilisateur as JwtPayload

    // Room personnelle, rejointe d'office : c'est là qu'arrivent les notifications.
    void socket.join(roomUtilisateur(utilisateur.utilisateurId))

    // Room de conversation, à la demande et sous autorisation — un client qui
    // forge un projetId étranger reçoit `false` et ne rejoint rien.
    socket.on('rejoindre:projet', async (projetId: unknown, callback?: (ok: boolean) => void) => {
      if (typeof projetId !== 'string') return callback?.(false)
      const autorise = await peutAccederAuProjet(utilisateur, projetId)
      if (autorise) await socket.join(roomProjet(projetId))
      callback?.(autorise)
    })

    socket.on('quitter:projet', (projetId: unknown) => {
      if (typeof projetId === 'string') void socket.leave(roomProjet(projetId))
    })
  })

  return io
}
