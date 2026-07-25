import { env } from '../../config/env'

/**
 * Client LLM gratuit **OpenRouter** — utilisé par la pré-validation d'idée
 * (Phase 3). Fournisseur volontairement distinct de Gemini (Phase 6,
 * `llmClient.ts`) pour ne pas partager le quota gratuit.
 *
 * OpenRouter expose une API compatible OpenAI ; on l'appelle en `fetch` brut,
 * sans SDK — ce module reste ainsi le seul point à changer pour basculer de
 * fournisseur.
 */

const PLACEHOLDER = 'A_REMPLACER_PAR_MA_CLE'
const URL_OPENROUTER = 'https://openrouter.ai/api/v1/chat/completions'
const TIMEOUT_MS = 30_000

export class OpenRouterError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OpenRouterError'
  }
}

/** Clé réellement exploitable ? Le placeholder du .env compte comme absente. */
function cleValide(): boolean {
  return Boolean(env.OPENROUTER_API_KEY) && env.OPENROUTER_API_KEY !== PLACEHOLDER
}

export const openRouterConfigure = cleValide()

/** Retire d'éventuelles clôtures ```json … ``` autour de la réponse. */
function nettoyerJson(texte: string): string {
  return texte
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim()
}

export interface ResultatOpenRouter<T> {
  donnees: T
  modeleUtilise: string
  brut: string
}

/**
 * Appelle OpenRouter et renvoie une réponse JSON typée.
 *
 * Ne masque rien : lève une `OpenRouterError` claire (clé absente, HTTP non-2xx,
 * timeout, JSON invalide). L'appelant — la pré-validation — la transforme en
 * `statutAnalyseIA: 'echouee'`, **jamais bloquant** pour la soumission.
 */
export async function appellerOpenRouter<T>(params: {
  systeme: string
  prompt: string
}): Promise<ResultatOpenRouter<T>> {
  if (!cleValide()) {
    throw new OpenRouterError(
      'Clé API OpenRouter absente ou non configurée : renseignez OPENROUTER_API_KEY dans le fichier .env du backend.',
    )
  }

  const controleur = new AbortController()
  const minuteur = setTimeout(() => controleur.abort(), TIMEOUT_MS)

  try {
    const reponse = await fetch(URL_OPENROUTER, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
        'Content-Type': 'application/json',
        // Recommandés par OpenRouter pour l'attribution (facultatifs).
        'HTTP-Referer': env.URL_FRONTEND,
        'X-Title': 'PFE Platform',
      },
      body: JSON.stringify({
        model: env.OPENROUTER_MODEL,
        messages: [
          { role: 'system', content: params.systeme },
          { role: 'user', content: params.prompt },
        ],
        response_format: { type: 'json_object' },
        temperature: 0.4,
      }),
      signal: controleur.signal,
    })

    if (!reponse.ok) {
      const detail = await reponse.text().catch(() => '')
      throw new OpenRouterError(`OpenRouter a répondu ${reponse.status} : ${detail.slice(0, 200)}`)
    }

    const json = (await reponse.json()) as {
      model?: string
      choices?: { message?: { content?: string } }[]
    }
    const contenu = json.choices?.[0]?.message?.content
    if (!contenu) throw new OpenRouterError('Réponse vide du modèle.')

    let donnees: T
    try {
      donnees = JSON.parse(nettoyerJson(contenu)) as T
    } catch {
      throw new OpenRouterError('Réponse du modèle non conforme au format JSON attendu.')
    }

    return { donnees, modeleUtilise: json.model ?? env.OPENROUTER_MODEL, brut: contenu }
  } catch (erreur) {
    if (erreur instanceof Error && erreur.name === 'AbortError') {
      throw new OpenRouterError(`Délai OpenRouter dépassé (${TIMEOUT_MS / 1000}s).`)
    }
    throw erreur instanceof OpenRouterError
      ? erreur
      : new OpenRouterError(erreur instanceof Error ? erreur.message : 'Échec inattendu OpenRouter.')
  } finally {
    clearTimeout(minuteur)
  }
}
