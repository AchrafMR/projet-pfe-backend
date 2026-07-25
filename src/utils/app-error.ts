import type { ErrorCode } from '../types/api'

/**
 * Erreur opérationnelle portant un code métier et un statut HTTP.
 * Les services lèvent cette erreur ; `errorHandler` la convertit en réponse.
 */
export class AppError extends Error {
  readonly statusCode: number
  readonly code: ErrorCode
  readonly isOperational: boolean

  constructor(message: string, statusCode = 500, code: ErrorCode = 'ERREUR_SERVEUR') {
    super(message)
    this.statusCode = statusCode
    this.code = code
    this.isOperational = true
    Error.captureStackTrace(this, this.constructor)
  }

  static badRequest(message = 'Requête invalide.', code: ErrorCode = 'VALIDATION') {
    return new AppError(message, 400, code)
  }

  static unauthorized(message = 'Authentification requise.', code: ErrorCode = 'NON_AUTHENTIFIE') {
    return new AppError(message, 401, code)
  }

  static forbidden(message = 'Accès refusé.', code: ErrorCode = 'ACCES_REFUSE') {
    return new AppError(message, 403, code)
  }

  static notFound(message = 'Ressource introuvable.', code: ErrorCode = 'INTROUVABLE') {
    return new AppError(message, 404, code)
  }

  static conflict(message = 'Conflit avec l’état actuel.', code: ErrorCode = 'CONFLIT') {
    return new AppError(message, 409, code)
  }

  static tooManyRequests(
    message = 'Trop de tentatives, réessayez plus tard.',
    code: ErrorCode = 'TROP_DE_REQUETES',
  ) {
    return new AppError(message, 429, code)
  }
}
