import { z } from 'zod'

export const idParamSchema = z.object({ id: z.string().uuid('Identifiant invalide.') })

export const projetSchema = z.object({
  titre: z.string().trim().min(5, 'Le titre doit contenir au moins 5 caractères.').max(200),
  description: z
    .string()
    .trim()
    .min(50, 'Décrivez le sujet en au moins 50 caractères.')
    .max(5000),
  type: z.enum(['pfe', 'stage'], { message: 'Le type doit être « pfe » ou « stage ».' }),
})

export const definirStatutProjetSchema = z
  .object({
    statut: z.enum(['valide', 'rejete'], { message: 'Statut invalide.' }),
    commentaireEncadrant: z.string().trim().max(2000).optional(),
  })
  .superRefine((valeurs, ctx) => {
    if (
      valeurs.statut === 'rejete' &&
      (!valeurs.commentaireEncadrant || valeurs.commentaireEncadrant.length < 5)
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'Un commentaire d’au moins 5 caractères est requis pour justifier un rejet.',
        path: ['commentaireEncadrant'],
      })
    }
  })

export const filtresProjetsSchema = z.object({
  statut: z.enum(['soumis', 'valide', 'rejete']).optional(),
  classeId: z.string().uuid().optional(),
})
