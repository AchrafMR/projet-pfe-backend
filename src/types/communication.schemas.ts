import { z } from 'zod'

const idSchema = z.string().uuid('Identifiant invalide.')

export const envoyerMessageSchema = z.object({
  projetId: idSchema,
  contenu: z
    .string()
    .trim()
    .min(1, 'Le message ne peut pas être vide.')
    .max(4000, 'Le message ne peut pas dépasser 4000 caractères.'),
})

export const parametreIdSchema = z.object({ id: idSchema })
export const parametreProjetIdSchema = z.object({ projetId: idSchema })
