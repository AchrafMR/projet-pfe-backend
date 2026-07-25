import type { Prisma, StatutProjet } from '../generated/prisma/client'
import { prisma } from '../config/prisma'
import { AppError } from '../utils/app-error'
import { envoyerEmailChangementStatutProjet } from './email.service'
import { notificationService } from './notification.service'
import { preValidationService } from './ia/pre-validation.service'

const selectionProjet = {
  id: true,
  etudiantId: true,
  encadrantId: true,
  anneeAcademique: true,
  titre: true,
  description: true,
  type: true,
  statut: true,
  statutAnalyseIA: true,
  scoreFaisabiliteIA: true,
  feedbackFaisabiliteIA: true,
  commentaireEncadrant: true,
  dateCreation: true,
  dateMiseAJour: true,
} as const

const selectionPersonne = { id: true, nomComplet: true, email: true } as const

interface DonneesProjet {
  titre: string
  description: string
  type: 'pfe' | 'stage'
}

interface Utilisateur {
  utilisateurId: string
  role: string
}

export const projetService = {
  /**
   * Soumission initiale.
   *
   * L'encadrant et l'année académique viennent de l'affectation active —
   * jamais de l'input utilisateur, pour empêcher un étudiant de se choisir
   * son propre encadrant.
   */
  async soumettre(etudiantId: string, donnees: DonneesProjet) {
    const affectation = await prisma.affectation.findFirst({
      where: { etudiantId, estActive: true },
    })
    if (!affectation) {
      throw AppError.badRequest(
        "Vous devez d'abord être affecté à un encadrant par l'administration avant de soumettre un sujet.",
      )
    }

    const existant = await prisma.projet.findUnique({
      where: {
        etudiantId_anneeAcademique: {
          etudiantId,
          anneeAcademique: affectation.anneeAcademique,
        },
      },
    })
    if (existant) {
      throw AppError.conflict(
        existant.statut === 'rejete'
          ? 'Votre sujet précédent a été rejeté : modifiez-le pour le resoumettre plutôt que d’en créer un nouveau.'
          : 'Vous avez déjà un projet pour cette année académique.',
      )
    }

    const projet = await prisma.projet.create({
      data: {
        etudiantId,
        encadrantId: affectation.encadrantId,
        anneeAcademique: affectation.anneeAcademique,
        titre: donnees.titre,
        description: donnees.description,
        type: donnees.type,
      },
    })

    // Awaité : l'étudiant reçoit son retour IA dans la même réponse. Un échec
    // LLM ne fait jamais échouer la soumission (voir preValidationService).
    await preValidationService.declencher(projet.id)

    return prisma.projet.findUniqueOrThrow({ where: { id: projet.id }, select: selectionProjet })
  },

  async monProjet(etudiantId: string) {
    return prisma.projet.findFirst({
      where: { etudiantId },
      orderBy: { dateCreation: 'desc' },
      // L'encadrant est joint pour l'affichage (en-tête de conversation, page projet).
      select: { ...selectionProjet, encadrant: { select: selectionPersonne } },
    })
  },

  /** Resoumission après rejet. Conserve `commentaireEncadrant` pour référence. */
  async modifier(id: string, etudiantId: string, donnees: DonneesProjet) {
    const projet = await prisma.projet.findUnique({ where: { id } })
    if (!projet) throw AppError.notFound('Projet introuvable.')
    if (projet.etudiantId !== etudiantId) {
      throw AppError.forbidden("Ce projet n'est pas le vôtre.")
    }
    if (projet.statut !== 'rejete') {
      throw AppError.badRequest(
        'Vous ne pouvez modifier votre sujet que s’il a été rejeté par votre encadrant.',
      )
    }

    await prisma.projet.update({
      where: { id },
      data: {
        titre: donnees.titre,
        description: donnees.description,
        type: donnees.type,
        statut: 'soumis',
        statutAnalyseIA: 'en_attente',
      },
    })

    await preValidationService.declencher(id)

    return prisma.projet.findUniqueOrThrow({ where: { id }, select: selectionProjet })
  },

  async parId(id: string, utilisateur: Utilisateur) {
    const projet = await prisma.projet.findUnique({
      where: { id },
      select: {
        ...selectionProjet,
        etudiant: { select: selectionPersonne },
        encadrant: { select: selectionPersonne },
      },
    })
    if (!projet) throw AppError.notFound('Projet introuvable.')

    const autorise =
      utilisateur.role === 'administration' ||
      (utilisateur.role === 'etudiant' && projet.etudiantId === utilisateur.utilisateurId) ||
      (utilisateur.role === 'encadrant' && projet.encadrantId === utilisateur.utilisateurId)

    if (!autorise) throw AppError.forbidden("Vous n'avez pas accès à ce projet.")

    return projet
  },

  /** Liste scopée par rôle : un encadrant ne voit jamais les projets d'un autre. */
  async lister(utilisateur: Utilisateur, filtres: { statut?: StatutProjet; classeId?: string }) {
    const where: Prisma.ProjetWhereInput = {
      ...(utilisateur.role === 'encadrant' && { encadrantId: utilisateur.utilisateurId }),
      ...(filtres.statut && { statut: filtres.statut }),
      ...(filtres.classeId && {
        etudiant: { inscriptions: { some: { estActive: true, classeId: filtres.classeId } } },
      }),
    }

    return prisma.projet.findMany({
      where,
      orderBy: { dateMiseAJour: 'desc' },
      select: {
        ...selectionProjet,
        etudiant: { select: selectionPersonne },
        // Résumés 1-1 pour les colonnes de statut (Phase 10) : peu coûteux,
        // évite une requête par ligne côté admin / encadrant.
        note: { select: { statut: true, noteFinale: true } },
        soutenance: { select: { statut: true, dateHeure: true } },
      },
    })
  },

  /** Validation ou rejet — encadrant assigné ou administration uniquement. */
  async definirStatut(
    id: string,
    utilisateur: Utilisateur,
    donnees: { statut: 'valide' | 'rejete'; commentaireEncadrant?: string },
  ) {
    const projet = await prisma.projet.findUnique({ where: { id } })
    if (!projet) throw AppError.notFound('Projet introuvable.')

    const autorise =
      utilisateur.role === 'administration' ||
      (utilisateur.role === 'encadrant' && projet.encadrantId === utilisateur.utilisateurId)
    if (!autorise) {
      throw AppError.forbidden("Vous n'êtes pas l'encadrant de cet étudiant.")
    }

    if (projet.statut !== 'soumis') {
      throw AppError.conflict('Ce projet a déjà été traité.')
    }

    const misAJour = await prisma.projet.update({
      where: { id },
      data: {
        statut: donnees.statut,
        commentaireEncadrant: donnees.commentaireEncadrant ?? null,
      },
      select: {
        ...selectionProjet,
        etudiant: { select: selectionPersonne },
      },
    })

    await envoyerEmailChangementStatutProjet({
      destinataire: misAJour.etudiant.email,
      nomComplet: misAJour.etudiant.nomComplet,
      titre: misAJour.titre,
      statut: donnees.statut,
      commentaireEncadrant: donnees.commentaireEncadrant,
    })

    await notificationService.creer({
      utilisateurId: misAJour.etudiantId,
      type: 'changement_statut',
      contenu:
        donnees.statut === 'valide'
          ? `Votre sujet « ${misAJour.titre} » a été validé.`
          : `Votre sujet « ${misAJour.titre} » a été rejeté — consultez le commentaire et resoumettez.`,
      lienCible: '/etudiant/projet',
    })

    return misAJour
  },
}
