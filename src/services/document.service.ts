import fs from 'node:fs/promises'
import path from 'node:path'
import type { TypeDocument } from '../generated/prisma/client'
import { dossierDocuments } from '../config/stockage'
import { prisma } from '../config/prisma'
import { AppError } from '../utils/app-error'

const selectionDocument = {
  id: true,
  projetId: true,
  type: true,
  urlFichier: true,
  urlRepoGit: true,
  nomFichier: true,
  version: true,
  estCourante: true,
  tailleFichier: true,
  dateDepot: true,
} as const

/** Extensions acceptées par type — vérifiées ici, après le filtre générique de multer. */
const EXTENSIONS_PAR_TYPE: Record<TypeDocument, string[]> = {
  rapport: ['.pdf', '.doc', '.docx'],
  presentation: ['.pdf', '.ppt', '.pptx'],
  code: ['.zip'],
}

interface Utilisateur {
  utilisateurId: string
  role: string
}

interface DonneesSoumission {
  projetId: string
  type: TypeDocument
  urlRepoGit?: string
}

interface FichierRecu {
  filename: string
  originalname: string
  size: number
}

/** Vérifie qu'un utilisateur peut consulter les documents d'un projet donné. */
function verifierAccesProjet(
  utilisateur: Utilisateur,
  projet: { etudiantId: string; encadrantId: string },
) {
  const autorise =
    utilisateur.role === 'administration' ||
    (utilisateur.role === 'etudiant' && projet.etudiantId === utilisateur.utilisateurId) ||
    (utilisateur.role === 'encadrant' && projet.encadrantId === utilisateur.utilisateurId)
  if (!autorise) throw AppError.forbidden("Vous n'avez pas accès aux documents de ce projet.")
}

export const documentService = {
  /**
   * Dépôt d'un document. Un redépôt pour le même (projet, type) crée une
   * nouvelle version : l'ancienne bascule `estCourante = false`, rien n'est
   * écrasé. Le fichier déjà écrit sur disque par multer est nettoyé si la
   * validation métier échoue après coup.
   */
  async soumettre(etudiantId: string, donnees: DonneesSoumission, fichier: FichierRecu | undefined) {
    const nettoyer = () =>
      fichier ? fs.unlink(path.join(dossierDocuments, fichier.filename)).catch(() => {}) : undefined

    const projet = await prisma.projet.findUnique({ where: { id: donnees.projetId } })
    if (!projet) {
      await nettoyer()
      throw AppError.notFound('Projet introuvable.')
    }
    if (projet.etudiantId !== etudiantId) {
      await nettoyer()
      throw AppError.forbidden("Ce projet n'est pas le vôtre.")
    }
    if (projet.statut !== 'valide') {
      await nettoyer()
      throw AppError.badRequest('Vous ne pouvez déposer de documents que pour un projet validé.')
    }

    if (donnees.type === 'code') {
      if (Boolean(fichier) === Boolean(donnees.urlRepoGit)) {
        await nettoyer()
        throw AppError.badRequest(
          'Pour le code, fournissez soit une archive .zip, soit un lien de repo Git — jamais les deux, jamais aucun.',
        )
      }
    } else if (donnees.urlRepoGit) {
      await nettoyer()
      throw AppError.badRequest('Un lien de repo Git n’est accepté que pour un document de type code.')
    } else if (!fichier) {
      throw AppError.badRequest('Un fichier est requis pour ce type de document.')
    }

    if (fichier) {
      const extension = path.extname(fichier.originalname).toLowerCase()
      if (!EXTENSIONS_PAR_TYPE[donnees.type].includes(extension)) {
        await nettoyer()
        throw AppError.badRequest(
          `Format non accepté pour ce type de document (${EXTENSIONS_PAR_TYPE[donnees.type].join(', ')} attendu).`,
        )
      }
    }

    return prisma.$transaction(async (tx) => {
      const precedent = await tx.document.findFirst({
        where: { projetId: donnees.projetId, type: donnees.type, estCourante: true },
      })

      if (precedent) {
        await tx.document.update({ where: { id: precedent.id }, data: { estCourante: false } })
      }

      return tx.document.create({
        data: {
          projetId: donnees.projetId,
          type: donnees.type,
          urlFichier: fichier?.filename ?? null,
          urlRepoGit: donnees.urlRepoGit ?? null,
          nomFichier: fichier?.originalname ?? null,
          version: (precedent?.version ?? 0) + 1,
          tailleFichier: fichier?.size ?? null,
        },
        select: selectionDocument,
      })
    })
  },

  /** Liste des documents d'un projet, scopée par rôle (étudiant propriétaire / encadrant assigné / admin). */
  async lister(
    projetId: string,
    utilisateur: Utilisateur,
    filtres: { type?: TypeDocument; courantesSeulement?: boolean },
  ) {
    const projet = await prisma.projet.findUnique({ where: { id: projetId } })
    if (!projet) throw AppError.notFound('Projet introuvable.')
    verifierAccesProjet(utilisateur, projet)

    return prisma.document.findMany({
      where: {
        projetId,
        ...(filtres.type && { type: filtres.type }),
        ...(filtres.courantesSeulement && { estCourante: true }),
      },
      orderBy: [{ type: 'asc' }, { version: 'desc' }],
      select: selectionDocument,
    })
  },

  /** Un document avec son fichier, après vérification d'accès. Utilisé pour le téléchargement. */
  async parIdAvecAutorisation(id: string, utilisateur: Utilisateur) {
    const document = await prisma.document.findUnique({
      where: { id },
      include: { projet: { select: { etudiantId: true, encadrantId: true } } },
    })
    if (!document) throw AppError.notFound('Document introuvable.')
    verifierAccesProjet(utilisateur, document.projet)

    return document
  },
}
