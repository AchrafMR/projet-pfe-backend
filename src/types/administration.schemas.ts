import { z } from 'zod'
import { motDePasseSchema } from './auth.schemas'

/** Format d'année académique : « 2025-2026 ». */
export const anneeAcademiqueSchema = z
  .string()
  .regex(/^\d{4}-\d{4}$/, 'Format attendu : AAAA-AAAA (ex. 2025-2026).')
  .refine((v) => {
    const [debut, fin] = v.split('-').map(Number)
    return fin === debut + 1
  }, 'L’année de fin doit suivre immédiatement celle de début (ex. 2025-2026).')

const idSchema = z.string().uuid('Identifiant invalide.')

/** Convertit « true »/« false » d'une query string en booléen. */
const booleenQuery = z
  .enum(['true', 'false'])
  .transform((v) => v === 'true')
  .optional()

// --- Filières ----------------------------------------------------------------

export const creerFiliereSchema = z.object({
  nom: z.string().trim().min(2, 'Le nom doit contenir au moins 2 caractères.').max(120),
  description: z.string().trim().max(500).optional().nullable(),
})

export const modifierFiliereSchema = z
  .object({
    nom: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    estActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Aucune modification fournie.')

// --- Classes -----------------------------------------------------------------

export const creerClasseSchema = z.object({
  filiereId: idSchema,
  nom: z.string().trim().min(1, 'Le nom de la classe est requis.').max(60),
  anneeAcademique: anneeAcademiqueSchema,
})

export const modifierClasseSchema = z
  .object({
    nom: z.string().trim().min(1).max(60).optional(),
    anneeAcademique: anneeAcademiqueSchema.optional(),
    estActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Aucune modification fournie.')

export const filtresClassesSchema = z.object({
  filiereId: idSchema.optional(),
  anneeAcademique: anneeAcademiqueSchema.optional(),
  inclureArchivees: booleenQuery,
})

// --- Utilisateurs ------------------------------------------------------------

export const creerUtilisateurSchema = z.object({
  email: z.string().trim().toLowerCase().email('Adresse email invalide.'),
  nomComplet: z.string().trim().min(2, 'Le nom complet est requis.').max(120),
  // `administration` est volontairement exclu : on ne crée pas d'admin depuis
  // l'interface, seulement par seed ou intervention en base.
  role: z.enum(['etudiant', 'encadrant'], {
    message: 'Le rôle doit être « etudiant » ou « encadrant ».',
  }),
  // Optionnel : si absent, un mot de passe temporaire est généré et envoyé
  // par email (comportement historique). Si fourni, l'admin le communique
  // lui-même à la personne concernée.
  motDePasse: motDePasseSchema.optional(),
})

export const modifierUtilisateurSchema = z
  .object({
    nomComplet: z.string().trim().min(2).max(120).optional(),
    photoProfilUrl: z.string().url('URL invalide.').nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Aucune modification fournie.')

export const definirMotDePasseSchema = z.object({
  motDePasse: motDePasseSchema,
})

export const filtresUtilisateursSchema = z.object({
  role: z.enum(['etudiant', 'encadrant', 'administration']).optional(),
  estActif: booleenQuery,
  classeId: idSchema.optional(),
  filiereId: idSchema.optional(),
  recherche: z.string().trim().min(1).max(120).optional(),
  page: z.coerce.number().int().positive().optional(),
  parPage: z.coerce.number().int().positive().max(100).optional(),
})

export const activationSchema = z.object({
  estActif: z.boolean(),
})

// --- Inscriptions ------------------------------------------------------------

export const creerInscriptionSchema = z.object({
  etudiantId: idSchema,
  classeId: idSchema,
})

export const filtresInscriptionsSchema = z.object({
  etudiantId: idSchema.optional(),
  classeId: idSchema.optional(),
  inclureHistorique: booleenQuery,
})

// --- Affectations ------------------------------------------------------------

export const creerAffectationSchema = z.object({
  etudiantId: idSchema,
  encadrantId: idSchema,
  anneeAcademique: anneeAcademiqueSchema,
})

export const filtresAffectationsSchema = z.object({
  etudiantId: idSchema.optional(),
  encadrantId: idSchema.optional(),
  anneeAcademique: anneeAcademiqueSchema.optional(),
  inclureHistorique: booleenQuery,
})

// --- Journal d'audit ---------------------------------------------------------

export const filtresAuditSchema = z.object({
  utilisateurId: idSchema.optional(),
  typeCible: z
    .enum(['utilisateur', 'filiere', 'classe', 'inscription', 'affectation'])
    .optional(),
  idCible: idSchema.optional(),
  page: z.coerce.number().int().positive().optional(),
  parPage: z.coerce.number().int().positive().max(100).optional(),
})

/** Paramètre `:id` d'URL. */
export const parametreIdSchema = z.object({ id: idSchema })
