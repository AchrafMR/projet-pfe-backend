import { prisma } from '../config/prisma'
import { env } from '../config/env'
import { envoyerEmailReunion } from './email.service'
import { notificationService } from './notification.service'
import { reunionService } from './reunion.service'

/** Fréquence de balayage. Une minute suffit : le rappel n'est pas à la seconde près. */
const INTERVALLE_MS = 60_000

let minuteur: NodeJS.Timeout | null = null

/**
 * Envoie les rappels des réunions qui commencent dans moins de
 * `DELAI_RAPPEL_REUNION_MINUTES`. Retourne le nombre de réunions rappelées.
 *
 * Deux garde-fous contre le double envoi :
 * - la fenêtre exclut le passé (une réunion ratée pendant un arrêt du serveur
 *   ne déclenche pas un rappel « dans 30 minutes » après coup) ;
 * - chaque réunion est **réservée atomiquement** (`updateMany` avec
 *   `rappelEnvoye: false` dans le WHERE) avant tout envoi : si une autre
 *   exécution l'a déjà prise, `count` vaut 0 et on passe.
 */
export async function executerRappels(): Promise<number> {
  const maintenant = new Date()
  const limite = new Date(maintenant.getTime() + env.DELAI_RAPPEL_REUNION_MINUTES * 60_000)

  const candidates = await prisma.reunion.findMany({
    where: {
      statut: 'planifiee',
      rappelEnvoye: false,
      dateHeure: { gte: maintenant, lte: limite },
    },
    select: {
      id: true,
      titre: true,
      lienVisio: true,
      dateHeure: true,
      projet: {
        select: {
          titre: true,
          etudiant: { select: { id: true, nomComplet: true, email: true } },
          encadrant: { select: { id: true, nomComplet: true, email: true } },
        },
      },
    },
  })

  let envoyes = 0

  for (const reunion of candidates) {
    // Réservation atomique : seule l'exécution qui bascule le drapeau envoie.
    const { count } = await prisma.reunion.updateMany({
      where: { id: reunion.id, rappelEnvoye: false },
      data: { rappelEnvoye: true },
    })
    if (count === 0) continue

    const dateFormatee = reunionService.formaterDate(reunion.dateHeure)
    const minutesAvant = Math.max(
      1,
      Math.round((reunion.dateHeure.getTime() - Date.now()) / 60_000),
    )

    // Les deux parties sont concernées par le rappel.
    const participants = [
      { personne: reunion.projet.etudiant, estEtudiant: true },
      { personne: reunion.projet.encadrant, estEtudiant: false },
    ]

    for (const { personne, estEtudiant } of participants) {
      await notificationService.creer({
        utilisateurId: personne.id,
        type: 'reunion_rappel',
        contenu: `« ${reunion.titre} » commence dans ${minutesAvant} minutes.`,
        lienCible: reunionService.lienReunions(estEtudiant),
      })
      await envoyerEmailReunion({
        destinataire: personne.email,
        nomComplet: personne.nomComplet,
        titre: reunion.titre,
        dateHeure: dateFormatee,
        lienVisio: reunion.lienVisio,
        projetTitre: reunion.projet.titre,
        variante: 'rappel',
        minutesAvant,
      })
    }

    envoyes++
  }

  return envoyes
}

/** Démarre le balayage périodique. Idempotent. */
export function demarrerPlanificateurRappels(): void {
  if (minuteur) return
  minuteur = setInterval(() => {
    // Une erreur de rappel ne doit jamais faire tomber le serveur.
    void executerRappels().catch((erreur) => {
      console.error('[rappel-reunion] échec du balayage', erreur)
    })
  }, INTERVALLE_MS)
  // Ne retient pas le process au moment de l'arrêt.
  minuteur.unref?.()
}

export function arreterPlanificateurRappels(): void {
  if (minuteur) clearInterval(minuteur)
  minuteur = null
}
