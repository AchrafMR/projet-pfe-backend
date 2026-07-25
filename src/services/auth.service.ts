import { prisma } from '../config/prisma'
import { env } from '../config/env'
import { AppError } from '../utils/app-error'
import { hacherMotDePasse, verifierMotDePasse } from '../utils/mot-de-passe'
import {
  dureeEnMs,
  genererAccessToken,
  genererJetonAleatoire,
  genererRefreshToken,
  hacherJeton,
  verifierRefreshToken,
} from '../utils/jetons'
import { envoyerEmailReinitialisation } from './email.service'
import type { JwtPayload, UserRole } from '../types/api'

/** Profil utilisateur exposé par l'API — ne contient jamais le hash du mot de passe. */
export interface UtilisateurPublic {
  id: string
  email: string
  nomComplet: string
  role: UserRole
  photoProfilUrl: string | null
  doitChangerMotDePasse: boolean
}

interface ResultatConnexion {
  utilisateur: UtilisateurPublic
  accessToken: string
  refreshToken: string
}

/** Sélection Prisma réutilisée partout où l'on renvoie un utilisateur. */
const selectionPublique = {
  id: true,
  email: true,
  nomComplet: true,
  role: true,
  photoProfilUrl: true,
  doitChangerMotDePasse: true,
} as const

/** Crée le couple de jetons et persiste le refresh token (hashé). */
async function creerSession(utilisateurId: string, role: UserRole) {
  const payload: JwtPayload = { utilisateurId, role }
  const accessToken = genererAccessToken(payload)
  const refreshToken = genererRefreshToken(payload)

  await prisma.tokenRafraichissement.create({
    data: {
      utilisateurId,
      tokenHash: hacherJeton(refreshToken),
      dateExpiration: new Date(Date.now() + dureeEnMs(env.JWT_REFRESH_EXPIRES_IN)),
    },
  })

  return { accessToken, refreshToken }
}

export const authService = {
  /**
   * Connexion par email + mot de passe.
   *
   * Le message d'erreur est volontairement identique pour un email inconnu et
   * un mot de passe faux : ne pas révéler quels emails existent en base.
   */
  async connexion(email: string, motDePasse: string): Promise<ResultatConnexion> {
    const utilisateur = await prisma.user.findUnique({ where: { email } })

    const erreurIdentifiants = AppError.unauthorized(
      'Email ou mot de passe incorrect.',
      'IDENTIFIANTS_INVALIDES',
    )

    if (!utilisateur) throw erreurIdentifiants

    if (!utilisateur.estActif) {
      throw AppError.forbidden(
        'Ce compte a été désactivé. Contactez l’administration.',
        'COMPTE_DESACTIVE',
      )
    }

    // Verrouillage anti brute-force encore actif ?
    if (utilisateur.verrouilleJusqua && utilisateur.verrouilleJusqua > new Date()) {
      const minutes = Math.ceil((utilisateur.verrouilleJusqua.getTime() - Date.now()) / 60000)
      throw AppError.tooManyRequests(
        `Trop de tentatives échouées. Réessayez dans ${minutes} minute${minutes > 1 ? 's' : ''}.`,
        'COMPTE_VERROUILLE',
      )
    }

    const motDePasseValide = await verifierMotDePasse(motDePasse, utilisateur.motDePasse)

    if (!motDePasseValide) {
      const tentatives = utilisateur.tentativesEchouees + 1
      const doitVerrouiller = tentatives >= env.MAX_TENTATIVES_CONNEXION

      await prisma.user.update({
        where: { id: utilisateur.id },
        data: {
          tentativesEchouees: doitVerrouiller ? 0 : tentatives,
          verrouilleJusqua: doitVerrouiller
            ? new Date(Date.now() + env.DUREE_VERROUILLAGE_MINUTES * 60_000)
            : null,
        },
      })

      if (doitVerrouiller) {
        throw AppError.tooManyRequests(
          `Trop de tentatives échouées. Compte verrouillé ${env.DUREE_VERROUILLAGE_MINUTES} minutes.`,
          'COMPTE_VERROUILLE',
        )
      }
      throw erreurIdentifiants
    }

    // Connexion réussie : on remet le compteur à zéro et on lève le verrou.
    if (utilisateur.tentativesEchouees > 0 || utilisateur.verrouilleJusqua) {
      await prisma.user.update({
        where: { id: utilisateur.id },
        data: { tentativesEchouees: 0, verrouilleJusqua: null },
      })
    }

    const { accessToken, refreshToken } = await creerSession(utilisateur.id, utilisateur.role)

    return {
      utilisateur: {
        id: utilisateur.id,
        email: utilisateur.email,
        nomComplet: utilisateur.nomComplet,
        role: utilisateur.role,
        photoProfilUrl: utilisateur.photoProfilUrl,
        doitChangerMotDePasse: utilisateur.doitChangerMotDePasse,
      },
      accessToken,
      refreshToken,
    }
  },

  /**
   * Renouvelle l'access token à partir d'un refresh token valide.
   * Rotation : l'ancien refresh token est révoqué et remplacé.
   */
  async rafraichir(refreshToken: string) {
    let payload: JwtPayload
    try {
      payload = verifierRefreshToken(refreshToken)
    } catch {
      throw AppError.unauthorized('Session expirée, reconnectez-vous.', 'TOKEN_EXPIRE')
    }

    const enregistrement = await prisma.tokenRafraichissement.findUnique({
      where: { tokenHash: hacherJeton(refreshToken) },
      include: { utilisateur: { select: selectionPublique } },
    })

    if (
      !enregistrement ||
      enregistrement.dateRevocation ||
      enregistrement.dateExpiration < new Date()
    ) {
      throw AppError.unauthorized('Session expirée, reconnectez-vous.', 'TOKEN_EXPIRE')
    }

    if (!enregistrement.utilisateur) {
      throw AppError.unauthorized('Session invalide.', 'TOKEN_INVALIDE')
    }

    await prisma.tokenRafraichissement.update({
      where: { id: enregistrement.id },
      data: { dateRevocation: new Date() },
    })

    const nouveaux = await creerSession(payload.utilisateurId, payload.role)

    return { utilisateur: enregistrement.utilisateur as UtilisateurPublic, ...nouveaux }
  },

  /** Révoque le refresh token courant. Idempotent : un token inconnu n'est pas une erreur. */
  async deconnexion(refreshToken: string): Promise<void> {
    await prisma.tokenRafraichissement.updateMany({
      where: { tokenHash: hacherJeton(refreshToken), dateRevocation: null },
      data: { dateRevocation: new Date() },
    })
  },

  /** Révoque toutes les sessions d'un utilisateur (changement de mot de passe, désactivation). */
  async revoquerToutesLesSessions(utilisateurId: string): Promise<void> {
    await prisma.tokenRafraichissement.updateMany({
      where: { utilisateurId, dateRevocation: null },
      data: { dateRevocation: new Date() },
    })
  },

  /**
   * Demande de réinitialisation.
   *
   * Ne révèle jamais si l'email existe : la réponse est identique dans tous les
   * cas. Sinon l'endpoint devient un moyen d'énumérer les comptes.
   */
  async demanderReinitialisation(email: string): Promise<void> {
    const utilisateur = await prisma.user.findUnique({ where: { email } })
    if (!utilisateur || !utilisateur.estActif) return

    const jeton = genererJetonAleatoire()

    await prisma.tokenReinitialisation.create({
      data: {
        utilisateurId: utilisateur.id,
        tokenHash: hacherJeton(jeton),
        dateExpiration: new Date(Date.now() + env.DUREE_TOKEN_RESET_MINUTES * 60_000),
      },
    })

    await envoyerEmailReinitialisation({
      destinataire: utilisateur.email,
      nomComplet: utilisateur.nomComplet,
      jeton,
      dureeMinutes: env.DUREE_TOKEN_RESET_MINUTES,
    })
  },

  /** Consomme un jeton de réinitialisation et applique le nouveau mot de passe. */
  async reinitialiserMotDePasse(jeton: string, nouveauMotDePasse: string): Promise<void> {
    const enregistrement = await prisma.tokenReinitialisation.findUnique({
      where: { tokenHash: hacherJeton(jeton) },
    })

    if (
      !enregistrement ||
      enregistrement.dateUtilisation ||
      enregistrement.dateExpiration < new Date()
    ) {
      throw AppError.badRequest(
        'Ce lien de réinitialisation est invalide ou expiré. Demandez-en un nouveau.',
        'TOKEN_INVALIDE',
      )
    }

    await prisma.$transaction([
      prisma.user.update({
        where: { id: enregistrement.utilisateurId },
        data: {
          motDePasse: await hacherMotDePasse(nouveauMotDePasse),
          doitChangerMotDePasse: false,
          tentativesEchouees: 0,
          verrouilleJusqua: null,
        },
      }),
      prisma.tokenReinitialisation.update({
        where: { id: enregistrement.id },
        data: { dateUtilisation: new Date() },
      }),
      // Toute session ouverte devient caduque après un changement de mot de passe.
      prisma.tokenRafraichissement.updateMany({
        where: { utilisateurId: enregistrement.utilisateurId, dateRevocation: null },
        data: { dateRevocation: new Date() },
      }),
    ])
  },

  /** Changement de mot de passe par l'utilisateur connecté (1re connexion ou volontaire). */
  async changerMotDePasse(
    utilisateurId: string,
    motDePasseActuel: string,
    nouveauMotDePasse: string,
  ): Promise<void> {
    const utilisateur = await prisma.user.findUnique({ where: { id: utilisateurId } })
    if (!utilisateur) throw AppError.notFound('Utilisateur introuvable.')

    const actuelValide = await verifierMotDePasse(motDePasseActuel, utilisateur.motDePasse)
    if (!actuelValide) {
      throw AppError.badRequest('Le mot de passe actuel est incorrect.', 'VALIDATION')
    }

    if (await verifierMotDePasse(nouveauMotDePasse, utilisateur.motDePasse)) {
      throw AppError.badRequest(
        'Le nouveau mot de passe doit être différent de l’actuel.',
        'VALIDATION',
      )
    }

    await prisma.user.update({
      where: { id: utilisateurId },
      data: {
        motDePasse: await hacherMotDePasse(nouveauMotDePasse),
        doitChangerMotDePasse: false,
      },
    })
  },

  /** Profil de l'utilisateur connecté. */
  async profil(utilisateurId: string): Promise<UtilisateurPublic> {
    const utilisateur = await prisma.user.findUnique({
      where: { id: utilisateurId },
      select: selectionPublique,
    })
    if (!utilisateur) throw AppError.notFound('Utilisateur introuvable.')
    return utilisateur as UtilisateurPublic
  },
}
