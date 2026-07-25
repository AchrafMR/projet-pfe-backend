import { z } from 'zod'

/**
 * Politique de mot de passe, partagée par la création, la réinitialisation
 * et le changement volontaire.
 */
export const motDePasseSchema = z
  .string()
  .min(8, 'Le mot de passe doit contenir au moins 8 caractères.')
  .max(128, 'Le mot de passe ne peut pas dépasser 128 caractères.')
  .regex(/[a-z]/, 'Le mot de passe doit contenir au moins une minuscule.')
  .regex(/[A-Z]/, 'Le mot de passe doit contenir au moins une majuscule.')
  .regex(/[0-9]/, 'Le mot de passe doit contenir au moins un chiffre.')

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Adresse email invalide.')

export const connexionSchema = z.object({
  email: emailSchema,
  // Pas de contrainte de format ici : un mot de passe existant peut être ancien.
  motDePasse: z.string().min(1, 'Le mot de passe est requis.'),
})

export const rafraichirSchema = z.object({
  refreshToken: z.string().min(1).optional(),
})

export const motDePasseOublieSchema = z.object({
  email: emailSchema,
})

export const reinitialiserSchema = z.object({
  jeton: z.string().min(1, 'Jeton manquant.'),
  nouveauMotDePasse: motDePasseSchema,
})

export const changerMotDePasseSchema = z.object({
  motDePasseActuel: z.string().min(1, 'Le mot de passe actuel est requis.'),
  nouveauMotDePasse: motDePasseSchema,
})

export type EntreeConnexion = z.infer<typeof connexionSchema>
export type EntreeReinitialiser = z.infer<typeof reinitialiserSchema>
export type EntreeChangerMotDePasse = z.infer<typeof changerMotDePasseSchema>
