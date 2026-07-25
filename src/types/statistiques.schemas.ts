import { z } from 'zod'

const idSchema = z.string().uuid('Identifiant invalide.')

/** Filtres du tableau de bord admin (ignorés pour étudiant / encadrant). */
export const filtresStatsSchema = z.object({
  anneeAcademique: z
    .string()
    .regex(/^\d{4}-\d{4}$/, 'Format attendu : AAAA-AAAA.')
    .optional(),
  filiereId: idSchema.optional(),
  classeId: idSchema.optional(),
})

export const filtresCalendrierSchema = z.object({
  anneeAcademique: z
    .string()
    .regex(/^\d{4}-\d{4}$/, 'Format attendu : AAAA-AAAA.')
    .optional(),
})
