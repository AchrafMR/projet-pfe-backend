import {
  GoogleGenerativeAI,
  type GenerationConfig,
  type ResponseSchema,
} from '@google/generative-ai'
import { env } from '../../config/env'

/**
 * Client LLM centralisé — **seul fichier qui connaît Google Gemini**.
 *
 * Changer de fournisseur plus tard ne touche que ce module : les services
 * revue-code / analyse-rapport n'appellent jamais l'API Gemini directement,
 * ils passent tous par `appellerLLM(...)`.
 *
 * La pré-validation d'idée (Phase 3) utilise un autre client gratuit
 * (`openrouter-client.ts`) : les deux coexistent volontairement, un fournisseur
 * par fonctionnalité pour ne pas partager le quota.
 */

const PLACEHOLDER = 'A_REMPLACER_PAR_MA_CLE'
const TIMEOUT_MS = 30_000
const MAX_RETRIES = 2

/** Clé réellement exploitable ? Le placeholder du .env compte comme absente. */
function cleValide(): boolean {
  return Boolean(env.GEMINI_API_KEY) && env.GEMINI_API_KEY !== PLACEHOLDER
}

const client = cleValide() ? new GoogleGenerativeAI(env.GEMINI_API_KEY as string) : null

/** Erreur LLM portant assez de contexte pour un `messageErreur` clair en base. */
export class LlmError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LlmError'
  }
}

export interface ResultatLLM<T> {
  donnees: T
  /** Modèle qui a réellement produit la réponse (principal ou fallback). */
  modeleUtilise: string
  /** Réponse brute (texte JSON) pour traçabilité interne. */
  brut: string
}

/** Une erreur de quota Gemini (429) justifie le passage au modèle de secours. */
function estErreurQuota(erreur: unknown): boolean {
  const message = erreur instanceof Error ? erreur.message : String(erreur)
  return /\b429\b|quota|rate.?limit|resource.?exhausted/i.test(message)
}

/** Course entre l'appel et un timeout : Gemini ne doit pas retenir la requête indéfiniment. */
function avecTimeout<T>(promesse: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promesse,
    new Promise<T>((_, rejeter) =>
      setTimeout(() => rejeter(new LlmError(`Délai LLM dépassé (${ms / 1000}s).`)), ms),
    ),
  ])
}

/** Fichier binaire envoyé nativement au modèle (ex. PDF scanné → vision). */
export interface FichierInline {
  mimeType: string
  donneesBase64: string
}

async function appelUnModele<T>(
  modele: string,
  prompt: string,
  systeme: string,
  schema: ResponseSchema,
  fichiers: FichierInline[],
): Promise<ResultatLLM<T>> {
  const generationConfig: GenerationConfig = {
    responseMimeType: 'application/json',
    responseSchema: schema,
  }

  const modeleGemini = client!.getGenerativeModel({
    model: modele,
    systemInstruction: systeme,
    generationConfig,
  })

  // Le texte d'abord, puis les éventuels fichiers (Gemini lit les PDF nativement,
  // y compris scannés — pas besoin d'extraction texte préalable).
  const parties = [
    { text: prompt },
    ...fichiers.map((f) => ({ inlineData: { mimeType: f.mimeType, data: f.donneesBase64 } })),
  ]

  const reponse = await avecTimeout(
    modeleGemini.generateContent(parties),
    TIMEOUT_MS,
  )

  const texte = reponse.response.text()
  if (!texte) throw new LlmError('Réponse vide du modèle.')

  let donnees: T
  try {
    donnees = JSON.parse(texte) as T
  } catch {
    throw new LlmError('Réponse du modèle non conforme au format JSON attendu.')
  }

  return { donnees, modeleUtilise: modele, brut: texte }
}

/**
 * Appelle le LLM et renvoie une réponse JSON typée validée par `schema`.
 *
 * Stratégie de résilience :
 * - jusqu'à `MAX_RETRIES` tentatives par modèle sur erreur réseau / timeout ;
 * - **bascule automatique** vers `GEMINI_MODEL_FALLBACK` si le modèle principal
 *   renvoie un 429 (quota atteint) ;
 * - lève une `LlmError` claire si tout échoue — jamais de crash, l'appelant la
 *   transforme en statut `echouee`.
 */
export async function appellerLLM<T>(params: {
  prompt: string
  systeme: string
  schema: ResponseSchema
  /** Fichiers joints (PDF…) envoyés nativement au modèle. */
  fichiers?: FichierInline[]
}): Promise<ResultatLLM<T>> {
  if (!client) {
    throw new LlmError(
      "Clé API Gemini absente ou non configurée : renseignez GEMINI_API_KEY dans le fichier .env du backend.",
    )
  }

  const fichiers = params.fichiers ?? []
  const modeles = [env.GEMINI_MODEL_PRINCIPAL, env.GEMINI_MODEL_FALLBACK]
  let derniereErreur: unknown

  for (let i = 0; i < modeles.length; i++) {
    const modele = modeles[i]

    for (let tentative = 0; tentative <= MAX_RETRIES; tentative++) {
      try {
        return await appelUnModele<T>(modele, params.prompt, params.systeme, params.schema, fichiers)
      } catch (erreur) {
        derniereErreur = erreur

        // Quota atteint : inutile d'insister sur ce modèle, on passe au suivant.
        if (estErreurQuota(erreur)) break

        // Dernière tentative de ce modèle épuisée : on abandonnera après la boucle.
        if (tentative === MAX_RETRIES) break

        // Backoff court avant de réessayer (réseau / timeout transitoire).
        await new Promise((r) => setTimeout(r, 500 * (tentative + 1)))
      }
    }
  }

  const detail = derniereErreur instanceof Error ? derniereErreur.message : String(derniereErreur)
  throw new LlmError(`Échec de l'analyse IA après tentatives et bascule de modèle : ${detail}`)
}

/** Exposé pour que les scripts / l'UI sachent si une vraie clé est configurée. */
export const geminiConfigure = cleValide()

