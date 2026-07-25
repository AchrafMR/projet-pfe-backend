import 'dotenv/config'
import { z } from 'zod'

/**
 * Schéma d'environnement. L'application échoue au démarrage si une variable
 * requise manque : aucun module n'a ainsi à se protéger d'un secret undefined.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL est requis'),

  JWT_SECRET: z.string().min(1, 'JWT_SECRET est requis'),
  JWT_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_SECRET: z.string().min(1, 'JWT_REFRESH_SECRET est requis'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),

  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  URL_FRONTEND: z.string().default('http://localhost:5173'),

  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(15).default(12),

  /** Anti brute-force : nombre de tentatives avant verrouillage temporaire. */
  MAX_TENTATIVES_CONNEXION: z.coerce.number().int().positive().default(5),
  /** Durée du verrouillage, en minutes. */
  DUREE_VERROUILLAGE_MINUTES: z.coerce.number().int().positive().default(15),
  /** Durée de validité d'un lien de réinitialisation, en minutes. */
  DUREE_TOKEN_RESET_MINUTES: z.coerce.number().int().positive().default(60),

  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().default('PFE Platform <no-reply@pfe-platform.local>'),

  // --- Phase 3 : pré-validation d'idée (OpenRouter, LLM gratuit) ---
  // Fournisseur distinct de Gemini (Phase 6) pour ne pas partager le quota.
  // Optionnelle : sans clé (ou placeholder), la pré-validation dégrade en
  // `echouee` sans jamais bloquer la soumission d'un sujet.
  OPENROUTER_API_KEY: z.string().optional(),
  // Modèle gratuit vérifié fonctionnel (JSON + français). Les slugs `:free` de
  // certains modèles (ex. llama-3.3) sont devenus payants → 404 : garder un
  // modèle réellement gratuit ici, réglable sans toucher au code.
  OPENROUTER_MODEL: z.string().default('openai/gpt-oss-20b:free'),

  // --- Phase 6 : modules IA revue de code / analyse de rapport (Google Gemini) ---
  // Optionnelle : sans clé (ou avec le placeholder), une analyse déclenchée passe
  // proprement en statut `echouee` — le serveur ne plante jamais au démarrage.
  GEMINI_API_KEY: z.string().optional(),
  // Alias « latest » maintenus par Google : ils pointent toujours vers le Flash
  // courant et ne se périment pas. Les identifiants figés type `gemini-2.5-flash`
  // sont bloqués « no longer available to new users » sur les clés récentes.
  GEMINI_MODEL_PRINCIPAL: z.string().default('gemini-flash-latest'),
  GEMINI_MODEL_FALLBACK: z.string().default('gemini-flash-lite-latest'),

  /** Combien de minutes avant une réunion le rappel part. */
  DELAI_RAPPEL_REUNION_MINUTES: z.coerce.number().int().positive().default(30),

  // --- Phase 10 : pondération de la note finale (ajustable sans changer le code) ---
  // Les poids sont renormalisés sur les composantes réellement présentes : un
  // stage sans note de code répartit 0.4 / 0.4 → 50 % / 50 %. Le total n'a donc
  // pas besoin de faire exactement 1.
  POIDS_NOTE_RAPPORT: z.coerce.number().positive().default(0.4),
  POIDS_NOTE_SOUTENANCE: z.coerce.number().positive().default(0.4),
  POIDS_NOTE_CODE: z.coerce.number().positive().default(0.2),

  // --- Phase 13 : rappel automatique d'échéance de soutenance ---
  // Combien de jours avant la soutenance le rappel (notif + email) part.
  DELAI_RAPPEL_SOUTENANCE_JOURS: z.coerce.number().int().positive().default(2),
  // Nom de l'établissement, affiché en en-tête du PDF d'évaluation.
  NOM_ETABLISSEMENT: z.string().default('Établissement — Plateforme PFE'),

  /** Dossier de stockage des documents déposés, relatif à la racine du backend. */
  DOSSIER_UPLOADS: z.string().default('uploads'),
  /** Taille max d'un document déposé, en méga-octets. */
  TAILLE_MAX_DOCUMENT_MO: z.coerce.number().int().positive().default(20),
})

// Les valeurs vides du .env (ex. `SMTP_PORT=`) arrivent en chaîne vide.
// On les retire pour que `.optional()` et `.default()` se comportent comme prévu.
const rawEnv = Object.fromEntries(
  Object.entries(process.env).filter(([, value]) => value !== ''),
)

const parsed = envSchema.safeParse(rawEnv)

if (!parsed.success) {
  console.error("Variables d'environnement invalides :", z.treeifyError(parsed.error))
  process.exit(1)
}

export const env = parsed.data
export const isProduction = env.NODE_ENV === 'production'
export const isDevelopment = env.NODE_ENV === 'development'

/** SMTP configuré ? Sinon les emails sont journalisés en console (dev). */
export const smtpConfigure = Boolean(env.SMTP_HOST && env.SMTP_PORT)
