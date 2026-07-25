import { z } from 'zod'

const idSchema = z.string().uuid('Identifiant invalide.')

/**
 * Lien de visio. On exige http(s) explicitement : un `z.string().url()` seul
 * accepterait `javascript:` ou `file:`, qui n'ont rien à faire dans un lien
 * affiché puis cliqué par l'autre partie.
 */
const lienVisioSchema = z
  .string()
  .trim()
  .url('Lien de visioconférence invalide.')
  .refine(
    (v) => /^https?:\/\//i.test(v),
    'Le lien doit commencer par http:// ou https:// (Zoom, Google Meet, Teams…).',
  )

export const creerReunionSchema = z.object({
  projetId: idSchema,
  titre: z
    .string()
    .trim()
    .min(3, 'Le titre doit contenir au moins 3 caractères.')
    .max(150, 'Le titre ne peut pas dépasser 150 caractères.'),
  lienVisio: lienVisioSchema,
  dateHeure: z.coerce.date({ message: 'Date et heure invalides.' }),
})

export const parametreIdSchema = z.object({ id: idSchema })
export const parametreProjetIdSchema = z.object({ projetId: idSchema })
