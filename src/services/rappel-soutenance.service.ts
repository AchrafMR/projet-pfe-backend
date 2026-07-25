import { prisma } from '../config/prisma'
import { env } from '../config/env'
import { envoyerEmailSoutenance } from './email.service'
import { notificationService } from './notification.service'

/** Fréquence de balayage. Un passage par heure suffit pour un rappel en jours. */
const INTERVALLE_MS = 60 * 60_000

let minuteur: NodeJS.Timeout | null = null

const formatDateFr = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'full',
  timeStyle: 'short',
  timeZone: 'Europe/Paris',
})

/**
 * Rappel d'échéance de soutenance (Phase 13). Envoie une notification + un email
 * à l'étudiant et à l'encadrant quand la soutenance entre dans la fenêtre des
 * `DELAI_RAPPEL_SOUTENANCE_JOURS` prochains jours. Retourne le nombre rappelé.
 *
 * Mêmes garde-fous que le rappel de réunion : la fenêtre exclut le passé et
 * chaque soutenance est **réservée atomiquement** (`updateMany` avec
 * `rappelEnvoye: false` dans le WHERE) avant tout envoi — jamais de double rappel.
 */
export async function executerRappelsSoutenances(): Promise<number> {
  const maintenant = new Date()
  const limite = new Date(
    maintenant.getTime() + env.DELAI_RAPPEL_SOUTENANCE_JOURS * 24 * 3_600_000,
  )

  const candidates = await prisma.soutenance.findMany({
    where: {
      statut: 'planifiee',
      rappelEnvoye: false,
      dateHeure: { gte: maintenant, lte: limite },
    },
    select: {
      id: true,
      dateHeure: true,
      salle: true,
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

  for (const soutenance of candidates) {
    const { count } = await prisma.soutenance.updateMany({
      where: { id: soutenance.id, rappelEnvoye: false },
      data: { rappelEnvoye: true },
    })
    if (count === 0) continue

    const dateFormatee = formatDateFr.format(soutenance.dateHeure)
    const participants = [
      { personne: soutenance.projet.etudiant, lien: '/etudiant/resultats' },
      { personne: soutenance.projet.encadrant, lien: '/encadrant/evaluations' },
    ]

    for (const { personne, lien } of participants) {
      await notificationService.creer({
        utilisateurId: personne.id,
        type: 'soutenance_planifiee',
        contenu: `Rappel : soutenance de « ${soutenance.projet.titre} » le ${dateFormatee}.`,
        lienCible: lien,
      })
      await envoyerEmailSoutenance({
        destinataire: personne.email,
        nomComplet: personne.nomComplet,
        projetTitre: soutenance.projet.titre,
        dateHeure: dateFormatee,
        salle: soutenance.salle,
        variante: 'rappel',
      })
    }

    envoyes++
  }

  return envoyes
}

/** Démarre le balayage périodique. Idempotent. */
export function demarrerPlanificateurRappelsSoutenances(): void {
  if (minuteur) return
  minuteur = setInterval(() => {
    void executerRappelsSoutenances().catch((erreur) => {
      console.error('[rappel-soutenance] échec du balayage', erreur)
    })
  }, INTERVALLE_MS)
  minuteur.unref?.()
}

export function arreterPlanificateurRappelsSoutenances(): void {
  if (minuteur) clearInterval(minuteur)
  minuteur = null
}
