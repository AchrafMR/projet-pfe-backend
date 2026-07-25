import type { Request, Response } from 'express'
import { authService } from '../services/auth.service'
import { sendSuccess } from '../utils/api-response'
import { AppError } from '../utils/app-error'
import { env, isProduction } from '../config/env'
import { dureeEnMs } from '../utils/jetons'
import {
  changerMotDePasseSchema,
  connexionSchema,
  motDePasseOublieSchema,
  reinitialiserSchema,
} from '../types/auth.schemas'

const NOM_COOKIE_REFRESH = 'refreshToken'

/**
 * Le refresh token vit dans un cookie httpOnly : inaccessible au JavaScript,
 * donc non exfiltrable par XSS. L'access token, lui, reste en mémoire côté client.
 */
function poserCookieRefresh(res: Response, refreshToken: string) {
  res.cookie(NOM_COOKIE_REFRESH, refreshToken, {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    maxAge: dureeEnMs(env.JWT_REFRESH_EXPIRES_IN),
    path: '/api/auth',
  })
}

function retirerCookieRefresh(res: Response) {
  res.clearCookie(NOM_COOKIE_REFRESH, { path: '/api/auth' })
}

/** Le refresh token peut venir du cookie (web) ou du body (clients non-navigateur). */
function lireRefreshToken(req: Request): string {
  const depuisCookie = (req.cookies as Record<string, string> | undefined)?.[NOM_COOKIE_REFRESH]
  const depuisBody = (req.body as { refreshToken?: string } | undefined)?.refreshToken
  const jeton = depuisCookie ?? depuisBody
  if (!jeton) {
    throw AppError.unauthorized('Session expirée, reconnectez-vous.', 'TOKEN_EXPIRE')
  }
  return jeton
}

/**
 * Les controllers valident les entrées (zod) et gèrent req/res.
 * Toute la logique métier vit dans les services.
 */
export const authController = {
  async connexion(req: Request, res: Response) {
    const { email, motDePasse } = connexionSchema.parse(req.body)
    const { utilisateur, accessToken, refreshToken } = await authService.connexion(
      email,
      motDePasse,
    )

    poserCookieRefresh(res, refreshToken)
    return sendSuccess(res, { utilisateur, accessToken })
  },

  async rafraichir(req: Request, res: Response) {
    const jeton = lireRefreshToken(req)
    const { utilisateur, accessToken, refreshToken } = await authService.rafraichir(jeton)

    poserCookieRefresh(res, refreshToken)
    return sendSuccess(res, { utilisateur, accessToken })
  },

  async deconnexion(req: Request, res: Response) {
    const depuisCookie = (req.cookies as Record<string, string> | undefined)?.[NOM_COOKIE_REFRESH]
    const depuisBody = (req.body as { refreshToken?: string } | undefined)?.refreshToken
    const jeton = depuisCookie ?? depuisBody

    if (jeton) await authService.deconnexion(jeton)

    retirerCookieRefresh(res)
    return sendSuccess(res, { message: 'Déconnexion effectuée.' })
  },

  async motDePasseOublie(req: Request, res: Response) {
    const { email } = motDePasseOublieSchema.parse(req.body)
    await authService.demanderReinitialisation(email)

    // Réponse volontairement identique que l'email existe ou non.
    return sendSuccess(res, {
      message: 'Si un compte existe pour cet email, un lien de réinitialisation vient d’être envoyé.',
    })
  },

  async reinitialiserMotDePasse(req: Request, res: Response) {
    const { jeton, nouveauMotDePasse } = reinitialiserSchema.parse(req.body)
    await authService.reinitialiserMotDePasse(jeton, nouveauMotDePasse)

    retirerCookieRefresh(res)
    return sendSuccess(res, {
      message: 'Mot de passe réinitialisé. Vous pouvez vous connecter.',
    })
  },

  async changerMotDePasse(req: Request, res: Response) {
    const { motDePasseActuel, nouveauMotDePasse } = changerMotDePasseSchema.parse(req.body)
    // `verifierAuth` garantit la présence de req.utilisateur sur cette route.
    const utilisateurId = req.utilisateur!.utilisateurId

    await authService.changerMotDePasse(utilisateurId, motDePasseActuel, nouveauMotDePasse)

    return sendSuccess(res, { message: 'Mot de passe mis à jour.' })
  },

  async profil(req: Request, res: Response) {
    const utilisateur = await authService.profil(req.utilisateur!.utilisateurId)
    return sendSuccess(res, { utilisateur })
  },
}
