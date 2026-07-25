import type { NextFunction, Request, Response } from 'express'
import { MulterError } from 'multer'
import { ZodError } from 'zod'
import { AppError } from '../utils/app-error'
import { sendError } from '../utils/api-response'
import { env, isProduction } from '../config/env'

/** 404 — aucune route n'a matché. */
export function notFoundHandler(req: Request, res: Response) {
  return sendError(res, `Route introuvable : ${req.method} ${req.originalUrl}`, 404, 'INTROUVABLE')
}

/**
 * Gestion d'erreurs centralisée. À enregistrer en dernier, après les routes.
 * Express 5 y achemine automatiquement les handlers async rejetés.
 * Aucune stack trace n'est exposée au client.
 */
export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
) {
  if (err instanceof ZodError) {
    const message = err.issues
      .map((i) => (i.path.length ? `${i.path.join('.')} : ${i.message}` : i.message))
      .join(' · ')
    return sendError(res, `Données invalides — ${message}`, 400, 'VALIDATION')
  }

  if (err instanceof AppError) {
    return sendError(res, err.message, err.statusCode, err.code)
  }

  if (err instanceof MulterError) {
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? `Fichier trop volumineux (${env.TAILLE_MAX_DOCUMENT_MO} Mo maximum).`
        : 'Fichier invalide.'
    return sendError(res, message, 400, 'VALIDATION')
  }

  console.error('Erreur non gérée :', err)

  // En dev on remonte le message brut pour déboguer ; en production, message générique.
  const message =
    !isProduction && err instanceof Error
      ? err.message
      : 'Une erreur interne est survenue. Réessayez dans un instant.'

  return sendError(res, message, 500, 'ERREUR_SERVEUR')
}
