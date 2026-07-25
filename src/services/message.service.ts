import { prisma } from '../config/prisma'
import { AppError } from '../utils/app-error'
import { emettreVersProjet } from '../sockets'
import { notificationService } from './notification.service'
import type { JwtPayload } from '../types/api'

const selectionMessage = {
  id: true,
  projetId: true,
  expediteurId: true,
  destinataireId: true,
  contenu: true,
  estLu: true,
  dateEnvoi: true,
  expediteur: { select: { id: true, nomComplet: true, role: true } },
} as const

/** Charge le projet et vérifie que l'utilisateur participe à sa conversation. */
async function projetAccessible(projetId: string, utilisateur: JwtPayload) {
  const projet = await prisma.projet.findUnique({
    where: { id: projetId },
    select: {
      id: true,
      titre: true,
      etudiantId: true,
      encadrantId: true,
      etudiant: { select: { id: true, nomComplet: true } },
      encadrant: { select: { id: true, nomComplet: true } },
    },
  })
  if (!projet) throw AppError.notFound('Projet introuvable.')

  const autorise =
    utilisateur.role === 'administration' ||
    projet.etudiantId === utilisateur.utilisateurId ||
    projet.encadrantId === utilisateur.utilisateurId
  if (!autorise) throw AppError.forbidden("Vous n'avez pas accès à cette conversation.")

  return projet
}

export const messageService = {
  /**
   * Envoie un message dans la conversation du projet. Le destinataire n'est
   * jamais fourni par le client : il est déduit du projet (étudiant ↔ encadrant),
   * ce qui rend impossible d'écrire à un tiers. L'admin est en lecture seule.
   */
  async envoyer(utilisateur: JwtPayload, donnees: { projetId: string; contenu: string }) {
    const projet = await projetAccessible(donnees.projetId, utilisateur)

    let destinataireId: string
    if (utilisateur.utilisateurId === projet.etudiantId) {
      destinataireId = projet.encadrantId
    } else if (utilisateur.utilisateurId === projet.encadrantId) {
      destinataireId = projet.etudiantId
    } else {
      throw AppError.forbidden(
        'La conversation est réservée à l’étudiant et à son encadrant — l’administration y accède en lecture seule.',
      )
    }

    const message = await prisma.message.create({
      data: {
        projetId: projet.id,
        expediteurId: utilisateur.utilisateurId,
        destinataireId,
        contenu: donnees.contenu,
      },
      select: selectionMessage,
    })

    // Temps réel vers les participants connectés à la conversation, puis
    // notification personnelle au destinataire (badge + accès depuis la cloche).
    emettreVersProjet(projet.id, 'message:nouveau', message)

    const lienCible =
      destinataireId === projet.etudiantId ? '/etudiant/messages' : '/encadrant/messages'
    await notificationService.creer({
      utilisateurId: destinataireId,
      type: 'nouveau_message',
      contenu: `Nouveau message de ${message.expediteur.nomComplet} — « ${projet.titre} »`,
      lienCible,
    })

    return message
  },

  /** Historique complet de la conversation, du plus ancien au plus récent. */
  async historique(projetId: string, utilisateur: JwtPayload) {
    await projetAccessible(projetId, utilisateur)

    return prisma.message.findMany({
      where: { projetId },
      orderBy: { dateEnvoi: 'asc' },
      select: selectionMessage,
    })
  },

  /** Marque un message reçu comme lu — le destinataire uniquement. */
  async marquerLu(id: string, utilisateur: JwtPayload) {
    const message = await prisma.message.findUnique({ where: { id } })
    if (!message) throw AppError.notFound('Message introuvable.')
    if (message.destinataireId !== utilisateur.utilisateurId) {
      throw AppError.forbidden('Seul le destinataire peut marquer ce message comme lu.')
    }

    return prisma.message.update({
      where: { id },
      data: { estLu: true },
      select: selectionMessage,
    })
  },

  /**
   * Marque comme lus tous les messages reçus dans une conversation — appelé
   * à l'ouverture du fil, plutôt qu'un PATCH par message.
   */
  async marquerConversationLue(projetId: string, utilisateur: JwtPayload) {
    await projetAccessible(projetId, utilisateur)
    await prisma.message.updateMany({
      where: { projetId, destinataireId: utilisateur.utilisateurId, estLu: false },
      data: { estLu: true },
    })
  },

  /** Compteurs de non-lus : total pour les dashboards, détail par projet pour les listes. */
  async nonLus(utilisateurId: string) {
    const parProjet = await prisma.message.groupBy({
      by: ['projetId'],
      where: { destinataireId: utilisateurId, estLu: false },
      _count: { id: true },
    })
    return {
      total: parProjet.reduce((somme, ligne) => somme + ligne._count.id, 0),
      parProjet: parProjet.map((ligne) => ({ projetId: ligne.projetId, nombre: ligne._count.id })),
    }
  },
}
