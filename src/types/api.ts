/**
 * Enveloppe de réponse API standard.
 * `error.message` est affiché tel quel à l'utilisateur (toast) : toujours clair
 * et actionnable, jamais un code brut ni une stack trace.
 * Garder ce type en phase avec `frontend/src/shared/types/api.ts`.
 */
export interface ApiError {
  code: ErrorCode
  message: string
}

export interface ApiResponse<T = unknown> {
  success: boolean
  data?: T
  error?: ApiError
}

/** Codes d'erreur exploitables programmatiquement par le frontend. */
export type ErrorCode =
  | 'VALIDATION'
  | 'NON_AUTHENTIFIE'
  | 'TOKEN_INVALIDE'
  | 'TOKEN_EXPIRE'
  | 'IDENTIFIANTS_INVALIDES'
  | 'COMPTE_DESACTIVE'
  | 'COMPTE_VERROUILLE'
  | 'CHANGEMENT_MDP_REQUIS'
  | 'ACCES_REFUSE'
  | 'INTROUVABLE'
  | 'CONFLIT'
  | 'TROP_DE_REQUETES'
  | 'ERREUR_SERVEUR'

/** Les trois rôles. Miroir de l'enum Prisma `Role`. */
export type UserRole = 'etudiant' | 'encadrant' | 'administration'

/** Contenu du JWT d'accès. Aucune donnée métier, uniquement l'identité. */
export interface JwtPayload {
  utilisateurId: string
  role: UserRole
}
