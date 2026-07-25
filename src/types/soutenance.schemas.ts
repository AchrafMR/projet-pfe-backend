import { z } from 'zod'

const idSchema = z.string().uuid('Identifiant invalide.')

const membreJurySchema = z.object({
  utilisateurId: idSchema,
  role: z.string().trim().max(60, 'Rôle trop long.').optional(),
})

const salleSchema = z.string().trim().max(80, 'Nom de salle trop long.')

export const planifierSoutenanceSchema = z.object({
  projetId: idSchema,
  dateHeure: z.coerce.date({ message: 'Date et heure invalides.' }),
  dureeMinutes: z
    .number()
    .int('La durée doit être un entier.')
    .min(15, 'La durée minimale est de 15 minutes.')
    .max(480, 'La durée maximale est de 480 minutes.')
    .optional(),
  salle: salleSchema.optional(),
  jury: z
    .array(membreJurySchema)
    .max(5, 'Un jury comporte au plus 5 membres.')
    .default([]),
})

export const modifierSoutenanceSchema = z
  .object({
    dateHeure: z.coerce.date({ message: 'Date et heure invalides.' }).optional(),
    dureeMinutes: z.number().int().min(15).max(480).optional(),
    salle: salleSchema.nullable().optional(),
    statut: z.enum(['planifiee', 'terminee', 'annulee']).optional(),
    jury: z.array(membreJurySchema).max(5, 'Un jury comporte au plus 5 membres.').optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: 'Aucune modification fournie.',
  })

export const parametreIdSchema = z.object({ id: idSchema })
export const parametreProjetIdSchema = z.object({ projetId: idSchema })
