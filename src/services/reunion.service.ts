import { prisma } from '../config/prisma'
import { AppError } from '../utils/app-error'
import { envoyerEmailReunion } from './email.service'
import { notificationService } from './notification.service'
import type { JwtPayload } from '../types/api'

const selectionReunion = {
  id: true,
  projetId: true,
  creePar: true,
  titre: true,
  lienVisio: true,
  dateHeure: true,
  statut: true,
  dateCreation: true,
  auteur: { select: { id: true, nomComplet: true, role: true } },
} as const

/**
 * Charge le projet et vérifie que l'utilisateur en fait partie.
 * L'administration a un accès en lecture (suivi), mais ne planifie pas :
 * une réunion appartient au couple étudiant–encadrant.
 */
async function projetAccessible(projetId: string, utilisateur: JwtPayload) {
  const projet = await prisma.projet.findUnique({
    where: { id: projetId },
    select: {
      id: true,
      titre: true,
      etudiantId: true,
      encadrantId: true,
      etudiant: { select: { id: true, nomComplet: true, email: true } },
      encadrant: { select: { id: true, nomComplet: true, email: true } },
    },
  })
  if (!projet) throw AppError.notFound('Projet introuvable.')

  const autorise =
    utilisateur.role === 'administration' ||
    projet.etudiantId === utilisateur.utilisateurId ||
    projet.encadrantId === utilisateur.utilisateurId
  if (!autorise) throw AppError.forbidden("Vous n'avez pas accès aux réunions de ce projet.")

  return projet
}

/** L'autre partie du binôme : celle à prévenir quand l'un agit. */
function destinataire(
  projet: { etudiantId: string; encadrantId: string },
  auteurId: string,
): string | null {
  if (auteurId === projet.etudiantId) return projet.encadrantId
  if (auteurId === projet.encadrantId) return projet.etudiantId
  return null
}

const formatDateFr = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'full',
  timeStyle: 'short',
  timeZone: 'Europe/Paris',
})

/** Route de la page réunions selon le rôle du destinataire. */
function lienReunions(estEtudiant: boolean): string {
  return estEtudiant ? '/etudiant/reunions' : '/encadrant/reunions'
}

export const reunionService = {
  /**
   * Planifie une réunion. L'étudiant porteur comme son encadrant peuvent le
   * faire ; l'administration non (elle observe le suivi, elle ne l'organise pas).
   */
  async creer(
    utilisateur: JwtPayload,
    donnees: { projetId: string; titre: string; lienVisio: string; dateHeure: Date },
  ) {
    const projet = await projetAccessible(donnees.projetId, utilisateur)

    const cible = destinataire(projet, utilisateur.utilisateurId)
    if (!cible) {
      throw AppError.forbidden(
        'Seuls l’étudiant et son encadrant peuvent planifier une réunion — l’administration y accède en lecture seule.',
      )
    }

    if (donnees.dateHeure.getTime() <= Date.now()) {
      throw AppError.badRequest('La date de la réunion doit être dans le futur.')
    }

    const reunion = await prisma.reunion.create({
      data: {
        projetId: projet.id,
        creePar: utilisateur.utilisateurId,
        titre: donnees.titre,
        lienVisio: donnees.lienVisio,
        dateHeure: donnees.dateHeure,
      },
      select: selectionReunion,
    })

    const cibleEstEtudiant = cible === projet.etudiantId
    const personneCible = cibleEstEtudiant ? projet.etudiant : projet.encadrant

    await notificationService.creer({
      utilisateurId: cible,
      type: 'reunion_planifiee',
      contenu: `${reunion.auteur.nomComplet} a planifié « ${reunion.titre} » le ${formatDateFr.format(reunion.dateHeure)}.`,
      lienCible: lienReunions(cibleEstEtudiant),
    })

    await envoyerEmailReunion({
      destinataire: personneCible.email,
      nomComplet: personneCible.nomComplet,
      titre: reunion.titre,
      dateHeure: formatDateFr.format(reunion.dateHeure),
      lienVisio: reunion.lienVisio,
      variante: 'planifiee',
      projetTitre: projet.titre,
    })

    return reunion
  },

  /**
   * Réunions d'un projet, à venir d'abord puis historique.
   * Le statut `terminee` est dérivé de la date au moment de la lecture : une
   * réunion passée n'a pas besoin d'une action manuelle pour sortir des « à venir ».
   */
  async lister(projetId: string, utilisateur: JwtPayload) {
    await projetAccessible(projetId, utilisateur)

    const reunions = await prisma.reunion.findMany({
      where: { projetId },
      orderBy: { dateHeure: 'desc' },
      select: selectionReunion,
    })

    const maintenant = Date.now()
    return {
      aVenir: reunions
        .filter((r) => r.statut === 'planifiee' && r.dateHeure.getTime() > maintenant)
        .reverse(),
      passees: reunions.filter(
        (r) => r.statut !== 'planifiee' || r.dateHeure.getTime() <= maintenant,
      ),
    }
  },

  /** Annulation par le créateur **ou** par l'autre partie — les deux sont concernés. */
  async annuler(id: string, utilisateur: JwtPayload) {
    const reunion = await prisma.reunion.findUnique({ where: { id } })
    if (!reunion) throw AppError.notFound('Réunion introuvable.')

    const projet = await projetAccessible(reunion.projetId, utilisateur)
    if (utilisateur.role === 'administration') {
      throw AppError.forbidden(
        'Seuls l’étudiant et son encadrant peuvent annuler une réunion.',
      )
    }
    if (reunion.statut === 'annulee') {
      throw AppError.conflict('Cette réunion est déjà annulée.')
    }

    const misAJour = await prisma.reunion.update({
      where: { id },
      data: { statut: 'annulee' },
      select: selectionReunion,
    })

    // Prévenir l'autre partie, qui n'est pas forcément l'auteur de la réunion.
    const cible = destinataire(projet, utilisateur.utilisateurId)
    if (cible) {
      const cibleEstEtudiant = cible === projet.etudiantId
      const personneCible = cibleEstEtudiant ? projet.etudiant : projet.encadrant

      await notificationService.creer({
        utilisateurId: cible,
        type: 'reunion_planifiee',
        contenu: `« ${misAJour.titre} » du ${formatDateFr.format(misAJour.dateHeure)} a été annulée.`,
        lienCible: lienReunions(cibleEstEtudiant),
      })
      await envoyerEmailReunion({
        destinataire: personneCible.email,
        nomComplet: personneCible.nomComplet,
        titre: misAJour.titre,
        dateHeure: formatDateFr.format(misAJour.dateHeure),
        lienVisio: misAJour.lienVisio,
        variante: 'annulee',
        projetTitre: projet.titre,
      })
    }

    return misAJour
  },

  /** Formate une date pour les rappels — factorisé pour le planificateur. */
  formaterDate: (date: Date) => formatDateFr.format(date),
  lienReunions,
}
