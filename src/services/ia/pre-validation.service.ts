import { prisma } from '../../config/prisma'
import { AppError } from '../../utils/app-error'
import { notificationService } from '../notification.service'
import { appellerOpenRouter } from './openrouter-client'

const SYSTEM_PROMPT = `Tu es un assistant qui pré-évalue la faisabilité d'un sujet de projet de fin d'études (PFE) ou de stage, avant sa validation par un encadrant humain.

Tu n'es pas le décideur final : ton rôle est d'aider l'étudiant à améliorer sa description, pas de valider ou rejeter le sujet. Reste bienveillant et constructif.

Évalue selon : la clarté du sujet, la faisabilité technique dans le temps imparti (PFE ≈ 6 mois, stage ≈ 3-4 mois), la précision de la description, la pertinence du périmètre.

Réponds UNIQUEMENT avec un objet JSON valide, en français, de la forme exacte :
{"score": <entier 0-100>, "resume": "<texte>", "pointsForts": ["..."], "pointsAmelioration": ["..."]}
N'ajoute aucun texte hors du JSON.`

interface ReponsePreValidation {
  score: number
  resume: string
  pointsForts: string[]
  pointsAmelioration: string[]
}

interface ResultatAnalyse {
  score: number
  feedback: string
}

/**
 * Appel LLM (OpenRouter, gratuit). Ne lève jamais : retourne `null` en cas
 * d'échec ou d'absence de clé — la pré-validation ne doit jamais bloquer la
 * soumission d'un sujet.
 */
async function analyserFaisabilite(
  titre: string,
  description: string,
  type: 'pfe' | 'stage',
): Promise<ResultatAnalyse | null> {
  try {
    const { donnees } = await appellerOpenRouter<ReponsePreValidation>({
      systeme: SYSTEM_PROMPT,
      prompt: `Titre : ${titre}\nType : ${type === 'pfe' ? "Projet de fin d'études" : 'Stage'}\n\nDescription :\n${description}`,
    })

    const pointsForts = Array.isArray(donnees.pointsForts) ? donnees.pointsForts : []
    const pointsAmelioration = Array.isArray(donnees.pointsAmelioration) ? donnees.pointsAmelioration : []

    const sections = [
      donnees.resume,
      pointsForts.length > 0 && `Points forts :\n${pointsForts.map((p) => `- ${p}`).join('\n')}`,
      pointsAmelioration.length > 0 &&
        `Pistes d'amélioration :\n${pointsAmelioration.map((p) => `- ${p}`).join('\n')}`,
    ].filter((section): section is string => Boolean(section))

    return { score: Number(donnees.score) || 0, feedback: sections.join('\n\n') }
  } catch (erreur) {
    console.error('[ia:pre-validation] échec de l’analyse', erreur)
    return null
  }
}

export const preValidationService = {
  /**
   * Lance l'analyse et enregistre le résultat.
   *
   * Jamais bloquant pour l'appelant : un échec LLM se traduit par
   * `statutAnalyseIA: 'echouee'`, jamais par une exception qui remonterait
   * jusqu'à la soumission du projet (`statut` reste `soumis`).
   */
  async declencher(projetId: string): Promise<void> {
    const projet = await prisma.projet.findUnique({ where: { id: projetId } })
    if (!projet) return

    const resultat = await analyserFaisabilite(projet.titre, projet.description, projet.type)

    await prisma.projet.update({
      where: { id: projetId },
      data: resultat
        ? {
            statutAnalyseIA: 'terminee',
            scoreFaisabiliteIA: resultat.score,
            feedbackFaisabiliteIA: resultat.feedback,
          }
        : { statutAnalyseIA: 'echouee' },
    })

    if (resultat) {
      await notificationService.creer({
        utilisateurId: projet.etudiantId,
        type: 'revue_ia_prete',
        contenu: `L'analyse IA de « ${projet.titre} » est prête — score ${resultat.score}/100.`,
        lienCible: '/etudiant/projet',
      })
    }
  },

  /**
   * Relance manuelle par l'étudiant propriétaire (ex. après un échec).
   * Refusée si une analyse est déjà en cours — évite un double appel LLM.
   */
  async redeclencher(projetId: string, etudiantId: string): Promise<void> {
    const projet = await prisma.projet.findUnique({ where: { id: projetId } })
    if (!projet) throw AppError.notFound('Projet introuvable.')
    if (projet.etudiantId !== etudiantId) {
      throw AppError.forbidden("Ce projet n'est pas le vôtre.")
    }
    if (projet.statutAnalyseIA === 'en_attente') {
      throw AppError.conflict('Une analyse est déjà en cours pour ce projet.')
    }

    await prisma.projet.update({ where: { id: projetId }, data: { statutAnalyseIA: 'en_attente' } })
    await preValidationService.declencher(projetId)
  },
}
