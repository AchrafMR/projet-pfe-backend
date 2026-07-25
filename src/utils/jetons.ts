import crypto from 'crypto'
import jwt from 'jsonwebtoken'
import { env } from '../config/env'
import type { JwtPayload } from '../types/api'

/** Génère l'access token JWT (courte durée). */
export function genererAccessToken(payload: JwtPayload): string {
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN,
  } as jwt.SignOptions)
}

/** Vérifie un access token. Lève si invalide ou expiré. */
export function verifierAccessToken(token: string): JwtPayload {
  return jwt.verify(token, env.JWT_SECRET) as JwtPayload
}

/** Génère le refresh token JWT (longue durée). */
export function genererRefreshToken(payload: JwtPayload): string {
  return jwt.sign(payload, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_EXPIRES_IN,
  } as jwt.SignOptions)
}

/** Vérifie un refresh token. Lève si invalide ou expiré. */
export function verifierRefreshToken(token: string): JwtPayload {
  return jwt.verify(token, env.JWT_REFRESH_SECRET) as JwtPayload
}

/**
 * Hash un jeton opaque pour stockage en base.
 * SHA-256 suffit ici : le jeton est déjà une valeur aléatoire à forte entropie,
 * on se protège seulement d'une fuite de la base (pas d'attaque par dictionnaire).
 */
export function hacherJeton(jeton: string): string {
  return crypto.createHash('sha256').update(jeton).digest('hex')
}

/** Jeton opaque aléatoire, pour les liens de réinitialisation. */
export function genererJetonAleatoire(): string {
  return crypto.randomBytes(32).toString('hex')
}

/** Convertit une durée type "7d" / "15m" en millisecondes. */
export function dureeEnMs(duree: string): number {
  const correspondance = /^(\d+)([smhd])$/.exec(duree.trim())
  if (!correspondance) {
    throw new Error(`Durée invalide : ${duree}`)
  }
  const valeur = Number(correspondance[1])
  const unite = correspondance[2]
  const facteurs: Record<string, number> = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  }
  return valeur * facteurs[unite]
}
