import type { Response } from 'express'
import type { ApiResponse, ErrorCode } from '../types/api'

/** Envoie une réponse de succès typée. */
export function sendSuccess<T>(res: Response, data: T, statusCode = 200) {
  const body: ApiResponse<T> = { success: true, data }
  return res.status(statusCode).json(body)
}

/**
 * Envoie une réponse d'erreur.
 * `message` part directement en toast côté client : le rédiger pour un humain.
 */
export function sendError(
  res: Response,
  message: string,
  statusCode = 500,
  code: ErrorCode = 'ERREUR_SERVEUR',
) {
  const body: ApiResponse<never> = { success: false, error: { code, message } }
  return res.status(statusCode).json(body)
}
