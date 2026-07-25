import { z } from 'zod'

const idSchema = z.string().uuid('Identifiant invalide.')

/** Une note /20, à 2 décimales près. */
const note20 = z
  .number({ message: 'Note invalide.' })
  .min(0, 'La note ne peut pas être négative.')
  .max(20, 'La note ne peut pas dépasser 20.')

const commentaire = z
  .string()
  .trim()
  .max(2000, 'Le commentaire ne peut pas dépasser 2000 caractères.')

/** L'encadrant propose : rapport et soutenance requis, code optionnel (renormalisé). */
export const proposerNoteSchema = z.object({
  noteRapport: note20,
  noteSoutenance: note20,
  noteCode: note20.nullable().optional(),
  commentaireEncadrant: commentaire.optional(),
})

/** L'admin valide, en ajustant éventuellement les composantes. Tout est optionnel. */
export const validerNoteSchema = z.object({
  noteRapport: note20.optional(),
  noteSoutenance: note20.optional(),
  noteCode: note20.nullable().optional(),
  commentaireAdmin: commentaire.optional(),
})

/** Le rejet doit être motivé — c'est ce qui distingue `rejetee` de `proposee`. */
export const rejeterNoteSchema = z.object({
  commentaireAdmin: commentaire.min(5, 'Un commentaire d’au moins 5 caractères est requis.'),
})

export const parametreIdSchema = z.object({ id: idSchema })
export const parametreProjetIdSchema = z.object({ projetId: idSchema })
