import { z } from 'zod'

const idSchema = z.string().uuid('Identifiant invalide.')

export const typeDocumentSchema = z.enum(['rapport', 'code', 'presentation'], {
  message: 'Le type doit être « rapport », « code » ou « presentation ».',
})

/** Corps de `POST /api/documents` — reçu en `multipart/form-data`, tous les champs sont des chaînes. */
export const soumettreDocumentSchema = z.object({
  projetId: idSchema,
  type: typeDocumentSchema,
  urlRepoGit: z.string().trim().url('URL de repo invalide.').optional(),
})

export const filtresDocumentsSchema = z.object({
  type: typeDocumentSchema.optional(),
  courantesSeulement: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
})

export const parametreProjetIdSchema = z.object({ projetId: idSchema })
export const parametreIdDocumentSchema = z.object({ id: idSchema })
