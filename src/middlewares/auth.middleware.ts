import type { NextFunction, Request, Response } from 'express'
import { prisma } from '../config/prisma'
import { verifierAccessToken } from '../utils/jetons'
import { AppError } from '../utils/app-error'
import type { JwtPayload, UserRole } from '../types/api'

declare global {
  namespace Express {
    interface Request {
      utilisateur?: JwtPayload
    }
  }
}

/**
 * Vérifie le Bearer token et attache l'identité à `req.utilisateur`.
 *
 * Le compte est revérifié en base à chaque requête : un compte désactivé après
 * l'émission du JWT doit être rejeté immédiatement, sans attendre l'expiration.
 */
export async function verifierAuth(req: Request, _res: Response, next: NextFunction) {
  const entete = req.headers.authorization

  if (!entete?.startsWith('Bearer ')) {
    return next(AppError.unauthorized('Authentification requise.', 'NON_AUTHENTIFIE'))
  }

  let payload: JwtPayload
  try {
    payload = verifierAccessToken(entete.slice(7))
  } catch {
    return next(AppError.unauthorized('Session expirée, reconnectez-vous.', 'TOKEN_EXPIRE'))
  }

  const utilisateur = await prisma.user.findUnique({
    where: { id: payload.utilisateurId },
    select: { id: true, role: true, estActif: true },
  })

  if (!utilisateur) {
    return next(AppError.unauthorized('Session invalide.', 'TOKEN_INVALIDE'))
  }

  if (!utilisateur.estActif) {
    return next(
      AppError.forbidden(
        'Ce compte a été désactivé. Contactez l’administration.',
        'COMPTE_DESACTIVE',
      ),
    )
  }

  // Le rôle est relu en base : une modification de rôle invalide le JWT en cours.
  req.utilisateur = { utilisateurId: utilisateur.id, role: utilisateur.role }
  return next()
}

/**
 * Restreint une route à certains rôles. À placer après `verifierAuth`.
 * C'est le seul point de contrôle qui fait foi — le frontend ne protège rien.
 */
export function verifierRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.utilisateur) {
      return next(AppError.unauthorized('Authentification requise.', 'NON_AUTHENTIFIE'))
    }
    if (!roles.includes(req.utilisateur.role)) {
      return next(
        AppError.forbidden(
          'Vous n’avez pas les droits nécessaires pour cette action.',
          'ACCES_REFUSE',
        ),
      )
    }
    return next()
  }
}

/**
 * Bloque toute route métier tant que l'utilisateur n'a pas changé son mot de
 * passe temporaire. À placer après `verifierAuth` sur les routes protégées.
 */
export async function verifierMotDePasseAJour(
  req: Request,
  _res: Response,
  next: NextFunction,
) {
  if (!req.utilisateur) {
    return next(AppError.unauthorized('Authentification requise.', 'NON_AUTHENTIFIE'))
  }

  const utilisateur = await prisma.user.findUnique({
    where: { id: req.utilisateur.utilisateurId },
    select: { doitChangerMotDePasse: true },
  })

  if (utilisateur?.doitChangerMotDePasse) {
    return next(
      AppError.forbidden(
        'Vous devez définir un nouveau mot de passe avant de continuer.',
        'CHANGEMENT_MDP_REQUIS',
      ),
    )
  }

  return next()
}
