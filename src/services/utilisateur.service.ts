import type { Prisma, Role } from '../generated/prisma/client'
import { prisma } from '../config/prisma'
import { AppError } from '../utils/app-error'
import { genererMotDePasseTemporaire, hacherMotDePasse } from '../utils/mot-de-passe'
import { auditService } from './audit.service'
import { envoyerEmailBienvenue } from './email.service'
import { authService } from './auth.service'

/** Champs exposés par l'API. Le hash du mot de passe n'en fait jamais partie. */
const selectionAdmin = {
  id: true,
  email: true,
  nomComplet: true,
  role: true,
  photoProfilUrl: true,
  estActif: true,
  doitChangerMotDePasse: true,
  dateCreation: true,
  dateMiseAJour: true,
} as const

/** Inscription courante, jointe aux listes pour afficher classe et filière. */
const inscriptionCourante = {
  where: { estActive: true },
  take: 1,
  select: {
    id: true,
    anneeAcademique: true,
    classe: {
      select: {
        id: true,
        nom: true,
        anneeAcademique: true,
        filiere: { select: { id: true, nom: true } },
      },
    },
  },
} as const

interface FiltresUtilisateurs {
  role?: Role
  estActif?: boolean
  classeId?: string
  filiereId?: string
  recherche?: string
  page?: number
  parPage?: number
}

interface DonneesCreation {
  email: string
  nomComplet: string
  role: Role
  /** Si fourni, remplace le mot de passe temporaire auto-généré. */
  motDePasse?: string
}

export const utilisateurService = {
  /**
   * Liste paginée et filtrable.
   *
   * Le filtre par classe/filière passe par les inscriptions actives : c'est ce
   * qui permet de ne jamais afficher « tous les étudiants de l'école » mélangés.
   */
  async lister(filtres: FiltresUtilisateurs) {
    const page = Math.max(1, filtres.page ?? 1)
    const parPage = Math.min(100, Math.max(1, filtres.parPage ?? 25))

    const where: Prisma.UserWhereInput = {
      ...(filtres.role && { role: filtres.role }),
      ...(filtres.estActif !== undefined && { estActif: filtres.estActif }),
      ...(filtres.recherche && {
        OR: [
          { nomComplet: { contains: filtres.recherche, mode: 'insensitive' } },
          { email: { contains: filtres.recherche, mode: 'insensitive' } },
        ],
      }),
      ...((filtres.classeId || filtres.filiereId) && {
        inscriptions: {
          some: {
            estActive: true,
            ...(filtres.classeId && { classeId: filtres.classeId }),
            ...(filtres.filiereId && { classe: { filiereId: filtres.filiereId } }),
          },
        },
      }),
    }

    const [utilisateurs, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: [{ estActif: 'desc' }, { nomComplet: 'asc' }],
        skip: (page - 1) * parPage,
        take: parPage,
        select: { ...selectionAdmin, inscriptions: inscriptionCourante },
      }),
      prisma.user.count({ where }),
    ])

    return { utilisateurs, total, page, parPage }
  },

  async parId(id: string) {
    const utilisateur = await prisma.user.findUnique({
      where: { id },
      select: {
        ...selectionAdmin,
        inscriptions: inscriptionCourante,
        affectationsEtudiant: {
          where: { estActive: true },
          take: 1,
          select: {
            id: true,
            anneeAcademique: true,
            encadrant: { select: { id: true, nomComplet: true, email: true } },
          },
        },
      },
    })
    if (!utilisateur) throw AppError.notFound('Utilisateur introuvable.')
    return utilisateur
  },

  /**
   * Crée un compte. Par défaut, un mot de passe temporaire est généré et
   * envoyé par email — le compte reste alors en `doitChangerMotDePasse`
   * (valeur par défaut du modèle, jamais surchargée ici). Si l'admin fournit
   * `donnees.motDePasse`, celui-ci est utilisé tel quel et n'est jamais
   * inclus dans l'email : c'est à l'admin de le communiquer lui-même.
   */
  async creer(donnees: DonneesCreation, auteurId: string) {
    const existant = await prisma.user.findUnique({ where: { email: donnees.email } })
    if (existant) {
      throw AppError.conflict(`Un compte existe déjà avec l'email ${donnees.email}.`)
    }

    const motDePasseDefiniParAdmin = Boolean(donnees.motDePasse)
    const motDePasseTemporaire = donnees.motDePasse ?? genererMotDePasseTemporaire()

    const utilisateur = await prisma.user.create({
      data: {
        email: donnees.email,
        nomComplet: donnees.nomComplet,
        role: donnees.role,
        motDePasse: await hacherMotDePasse(motDePasseTemporaire),
      },
      select: selectionAdmin,
    })

    // L'email ne doit pas faire échouer la création : le service le journalise
    // en cas d'échec, l'admin peut relancer une réinitialisation.
    await envoyerEmailBienvenue({
      destinataire: utilisateur.email,
      nomComplet: utilisateur.nomComplet,
      motDePasseTemporaire: motDePasseDefiniParAdmin ? undefined : motDePasseTemporaire,
    })

    await auditService.tracer({
      utilisateurId: auteurId,
      action: 'creation_compte',
      typeCible: 'utilisateur',
      idCible: utilisateur.id,
      metadonnees: {
        email: utilisateur.email,
        role: utilisateur.role,
        motDePasseDefiniParAdmin,
      },
    })

    return utilisateur
  },

  /** Modification du profil. Le rôle et l'email de connexion ne changent jamais. */
  async modifier(
    id: string,
    donnees: { nomComplet?: string; photoProfilUrl?: string | null },
    auteurId: string,
  ) {
    const utilisateur = await prisma.user.findUnique({ where: { id } })
    if (!utilisateur) throw AppError.notFound('Utilisateur introuvable.')

    const misAJour = await prisma.user.update({
      where: { id },
      data: donnees,
      select: selectionAdmin,
    })

    await auditService.tracer({
      utilisateurId: auteurId,
      action: 'modification_compte',
      typeCible: 'utilisateur',
      idCible: id,
      metadonnees: { avant: { nomComplet: utilisateur.nomComplet }, apres: donnees },
    })

    return misAJour
  },

  /**
   * Active ou désactive un compte. Jamais de suppression physique :
   * l'historique (projets, notes, messages) doit rester consultable.
   */
  async definirActivation(id: string, estActif: boolean, auteurId: string) {
    if (id === auteurId && !estActif) {
      throw AppError.badRequest('Vous ne pouvez pas désactiver votre propre compte.')
    }

    const utilisateur = await prisma.user.findUnique({ where: { id } })
    if (!utilisateur) throw AppError.notFound('Utilisateur introuvable.')

    if (utilisateur.estActif === estActif) {
      return prisma.user.findUniqueOrThrow({ where: { id }, select: selectionAdmin })
    }

    const misAJour = await prisma.user.update({
      where: { id },
      data: {
        estActif,
        // Réactiver lève aussi un éventuel verrouillage anti brute-force.
        ...(estActif && { tentativesEchouees: 0, verrouilleJusqua: null }),
      },
      select: selectionAdmin,
    })

    // Désactiver doit couper les sessions en cours, pas seulement bloquer les
    // prochaines connexions : sinon le compte reste utilisable jusqu'à expiration.
    if (!estActif) {
      await authService.revoquerToutesLesSessions(id)
    }

    await auditService.tracer({
      utilisateurId: auteurId,
      action: estActif ? 'reactivation_compte' : 'desactivation_compte',
      typeCible: 'utilisateur',
      idCible: id,
      metadonnees: { email: utilisateur.email },
    })

    return misAJour
  },

  /**
   * Réinitialise le mot de passe depuis l'administration (compte bloqué,
   * email de bienvenue perdu…). Renvoie un mot de passe temporaire par email.
   */
  async reinitialiserMotDePasse(id: string, auteurId: string) {
    const utilisateur = await prisma.user.findUnique({ where: { id } })
    if (!utilisateur) throw AppError.notFound('Utilisateur introuvable.')

    const motDePasseTemporaire = genererMotDePasseTemporaire()

    await prisma.user.update({
      where: { id },
      data: {
        motDePasse: await hacherMotDePasse(motDePasseTemporaire),
        doitChangerMotDePasse: true,
        tentativesEchouees: 0,
        verrouilleJusqua: null,
      },
    })

    await authService.revoquerToutesLesSessions(id)

    await envoyerEmailBienvenue({
      destinataire: utilisateur.email,
      nomComplet: utilisateur.nomComplet,
      motDePasseTemporaire,
    })

    await auditService.tracer({
      utilisateurId: auteurId,
      action: 'reinitialisation_mot_de_passe_admin',
      typeCible: 'utilisateur',
      idCible: id,
      metadonnees: { email: utilisateur.email },
    })
  },

  /**
   * Définit directement un mot de passe choisi par l'administration —
   * distinct de `reinitialiserMotDePasse` qui génère une valeur aléatoire
   * envoyée par email. Ici, aucun email n'est envoyé : l'admin communique le
   * mot de passe lui-même. Comme pour une réinitialisation, les sessions en
   * cours sont coupées et le changement est exigé à la prochaine connexion.
   */
  async definirMotDePasse(id: string, motDePasse: string, auteurId: string) {
    const utilisateur = await prisma.user.findUnique({ where: { id } })
    if (!utilisateur) throw AppError.notFound('Utilisateur introuvable.')

    await prisma.user.update({
      where: { id },
      data: {
        motDePasse: await hacherMotDePasse(motDePasse),
        doitChangerMotDePasse: true,
        tentativesEchouees: 0,
        verrouilleJusqua: null,
      },
    })

    await authService.revoquerToutesLesSessions(id)

    await auditService.tracer({
      utilisateurId: auteurId,
      action: 'modification_mot_de_passe_admin',
      typeCible: 'utilisateur',
      idCible: id,
      metadonnees: { email: utilisateur.email },
    })
  },
}
