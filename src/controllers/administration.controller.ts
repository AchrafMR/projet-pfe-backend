import type { Request, Response } from 'express'
import { affectationService } from '../services/affectation.service'
import { auditService } from '../services/audit.service'
import { classeService } from '../services/classe.service'
import { filiereService } from '../services/filiere.service'
import { inscriptionService } from '../services/inscription.service'
import { utilisateurService } from '../services/utilisateur.service'
import { sendSuccess } from '../utils/api-response'
import {
  activationSchema,
  creerAffectationSchema,
  creerClasseSchema,
  creerFiliereSchema,
  creerInscriptionSchema,
  creerUtilisateurSchema,
  definirMotDePasseSchema,
  filtresAffectationsSchema,
  filtresAuditSchema,
  filtresClassesSchema,
  filtresInscriptionsSchema,
  filtresUtilisateursSchema,
  modifierClasseSchema,
  modifierFiliereSchema,
  modifierUtilisateurSchema,
  parametreIdSchema,
} from '../types/administration.schemas'

/** `verifierAuth` garantit la présence de req.utilisateur sur ces routes. */
const auteur = (req: Request) => req.utilisateur!.utilisateurId

export const filiereController = {
  async lister(req: Request, res: Response) {
    const { inclureArchivees } = filtresClassesSchema.pick({ inclureArchivees: true }).parse(req.query)
    return sendSuccess(res, { filieres: await filiereService.lister({ inclureArchivees }) })
  },

  async creer(req: Request, res: Response) {
    const donnees = creerFiliereSchema.parse(req.body)
    return sendSuccess(res, { filiere: await filiereService.creer(donnees, auteur(req)) }, 201)
  },

  async modifier(req: Request, res: Response) {
    const { id } = parametreIdSchema.parse(req.params)
    const donnees = modifierFiliereSchema.parse(req.body)
    return sendSuccess(res, { filiere: await filiereService.modifier(id, donnees, auteur(req)) })
  },
}

export const classeController = {
  async lister(req: Request, res: Response) {
    const filtres = filtresClassesSchema.parse(req.query)
    return sendSuccess(res, { classes: await classeService.lister(filtres) })
  },

  async creer(req: Request, res: Response) {
    const donnees = creerClasseSchema.parse(req.body)
    return sendSuccess(res, { classe: await classeService.creer(donnees, auteur(req)) }, 201)
  },

  async modifier(req: Request, res: Response) {
    const { id } = parametreIdSchema.parse(req.params)
    const donnees = modifierClasseSchema.parse(req.body)
    return sendSuccess(res, { classe: await classeService.modifier(id, donnees, auteur(req)) })
  },
}

export const utilisateurController = {
  async lister(req: Request, res: Response) {
    const filtres = filtresUtilisateursSchema.parse(req.query)
    return sendSuccess(res, await utilisateurService.lister(filtres))
  },

  async detail(req: Request, res: Response) {
    const { id } = parametreIdSchema.parse(req.params)
    return sendSuccess(res, { utilisateur: await utilisateurService.parId(id) })
  },

  async creer(req: Request, res: Response) {
    const donnees = creerUtilisateurSchema.parse(req.body)
    const utilisateur = await utilisateurService.creer(donnees, auteur(req))
    return sendSuccess(res, { utilisateur }, 201)
  },

  async modifier(req: Request, res: Response) {
    const { id } = parametreIdSchema.parse(req.params)
    const donnees = modifierUtilisateurSchema.parse(req.body)
    return sendSuccess(res, { utilisateur: await utilisateurService.modifier(id, donnees, auteur(req)) })
  },

  async definirActivation(req: Request, res: Response) {
    const { id } = parametreIdSchema.parse(req.params)
    const { estActif } = activationSchema.parse(req.body)
    const utilisateur = await utilisateurService.definirActivation(id, estActif, auteur(req))
    return sendSuccess(res, { utilisateur })
  },

  async reinitialiserMotDePasse(req: Request, res: Response) {
    const { id } = parametreIdSchema.parse(req.params)
    await utilisateurService.reinitialiserMotDePasse(id, auteur(req))
    return sendSuccess(res, {
      message: 'Un mot de passe temporaire vient d’être envoyé par email.',
    })
  },

  async definirMotDePasse(req: Request, res: Response) {
    const { id } = parametreIdSchema.parse(req.params)
    const { motDePasse } = definirMotDePasseSchema.parse(req.body)
    await utilisateurService.definirMotDePasse(id, motDePasse, auteur(req))
    return sendSuccess(res, { message: 'Le mot de passe a été mis à jour.' })
  },
}

export const inscriptionController = {
  async lister(req: Request, res: Response) {
    const filtres = filtresInscriptionsSchema.parse(req.query)
    return sendSuccess(res, { inscriptions: await inscriptionService.lister(filtres) })
  },

  async creer(req: Request, res: Response) {
    const donnees = creerInscriptionSchema.parse(req.body)
    const inscription = await inscriptionService.creer(donnees, auteur(req))
    return sendSuccess(res, { inscription }, 201)
  },

  async cloturer(req: Request, res: Response) {
    const { id } = parametreIdSchema.parse(req.params)
    return sendSuccess(res, { inscription: await inscriptionService.cloturer(id, auteur(req)) })
  },
}

export const affectationController = {
  async lister(req: Request, res: Response) {
    const filtres = filtresAffectationsSchema.parse(req.query)
    return sendSuccess(res, { affectations: await affectationService.lister(filtres) })
  },

  async creer(req: Request, res: Response) {
    const donnees = creerAffectationSchema.parse(req.body)
    const affectation = await affectationService.creer(donnees, auteur(req))
    return sendSuccess(res, { affectation }, 201)
  },

  async cloturer(req: Request, res: Response) {
    const { id } = parametreIdSchema.parse(req.params)
    return sendSuccess(res, { affectation: await affectationService.cloturer(id, auteur(req)) })
  },
}

export const auditController = {
  async lister(req: Request, res: Response) {
    const filtres = filtresAuditSchema.parse(req.query)
    return sendSuccess(res, await auditService.lister(filtres))
  },
}
