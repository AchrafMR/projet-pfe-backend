import type { Prisma } from '../generated/prisma/client'
import { prisma } from '../config/prisma'
import type { JwtPayload } from '../types/api'
import {
  avancementService,
  calculerAvancement,
  contexteDepuisProjet,
} from './avancement.service'

interface FiltresStats {
  anneeAcademique?: string
  filiereId?: string
  classeId?: string
}

// --- Étudiant ----------------------------------------------------------------

async function tableauEtudiant(utilisateurId: string) {
  const projet = await prisma.projet.findFirst({
    where: { etudiantId: utilisateurId },
    orderBy: { dateCreation: 'desc' },
    select: {
      ...avancementService.selectionContexte,
      id: true,
      titre: true,
      dateCreation: true,
      encadrant: { select: { nomComplet: true } },
      soutenance: { select: { dateHeure: true, salle: true, statut: true } },
    },
  })

  if (!projet) {
    return { role: 'etudiant' as const, projet: null, avancement: null }
  }

  const avancement = calculerAvancement(contexteDepuisProjet(projet))
  const noteValidee = projet.note?.statut === 'validee'

  return {
    role: 'etudiant' as const,
    projet: {
      id: projet.id,
      titre: projet.titre,
      statut: projet.statut,
      encadrant: projet.encadrant?.nomComplet ?? null,
    },
    avancement,
    noteDisponible: noteValidee,
    soutenance:
      projet.soutenance && projet.soutenance.statut !== 'annulee' ? projet.soutenance : null,
  }
}

// --- Encadrant ---------------------------------------------------------------

async function tableauEncadrant(utilisateurId: string) {
  const projets = await prisma.projet.findMany({
    where: { encadrantId: utilisateurId },
    orderBy: { dateMiseAJour: 'desc' },
    select: {
      ...avancementService.selectionContexte,
      id: true,
      titre: true,
      etudiant: { select: { id: true, nomComplet: true } },
    },
  })

  const parStatut = { soumis: 0, valide: 0, rejete: 0 }
  let notesARevoir = 0
  const etudiants = projets.map((p) => {
    parStatut[p.statut] += 1
    if (p.note?.statut === 'rejetee') notesARevoir += 1
    return {
      projetId: p.id,
      titre: p.titre,
      etudiant: p.etudiant,
      statut: p.statut,
      avancement: calculerAvancement(contexteDepuisProjet(p)).pourcentage,
      noteFinale: p.note?.statut === 'validee' ? p.note.noteFinale : null,
    }
  })

  return {
    role: 'encadrant' as const,
    totaux: {
      etudiants: projets.length,
      projetsSoumis: parStatut.soumis,
      projetsValides: parStatut.valide,
      projetsRejetes: parStatut.rejete,
    },
    actionsEnAttente: {
      sujetsAValider: parStatut.soumis,
      notesARevoir,
    },
    repartitionStatuts: [
      { statut: 'soumis', count: parStatut.soumis },
      { statut: 'valide', count: parStatut.valide },
      { statut: 'rejete', count: parStatut.rejete },
    ],
    etudiants,
  }
}

// --- Administration ----------------------------------------------------------

function whereProjetAdmin(filtres: FiltresStats): Prisma.ProjetWhereInput {
  return {
    ...(filtres.anneeAcademique && { anneeAcademique: filtres.anneeAcademique }),
    ...((filtres.filiereId || filtres.classeId) && {
      etudiant: {
        inscriptions: {
          some: {
            estActive: true,
            ...(filtres.classeId && { classeId: filtres.classeId }),
            ...(filtres.filiereId && { classe: { filiereId: filtres.filiereId } }),
          },
        },
      },
    }),
  }
}

async function tableauAdmin(filtres: FiltresStats) {
  const whereProjet = whereProjetAdmin(filtres)

  const [
    utilisateurs,
    comptesActifs,
    etudiants,
    encadrants,
    parStatutBrut,
    parEncadrantBrut,
    revuesTotal,
    revuesTerminees,
    analysesTotal,
    analysesTerminees,
    projetsScopes,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { estActif: true } }),
    prisma.user.count({ where: { role: 'etudiant' } }),
    prisma.user.count({ where: { role: 'encadrant' } }),
    prisma.projet.groupBy({ by: ['statut'], where: whereProjet, _count: { _all: true } }),
    prisma.projet.groupBy({ by: ['encadrantId'], where: whereProjet, _count: { _all: true } }),
    prisma.revueCode.count(),
    prisma.revueCode.count({ where: { statut: 'terminee' } }),
    prisma.analyseRapport.count(),
    prisma.analyseRapport.count({ where: { statut: 'terminee' } }),
    // Projets scopés joints à la classe/filière active de l'étudiant, pour
    // agréger par filière et par classe en une seule requête.
    prisma.projet.findMany({
      where: whereProjet,
      select: {
        statut: true,
        etudiant: {
          select: {
            inscriptions: {
              where: { estActive: true },
              take: 1,
              select: { classe: { select: { id: true, nom: true, filiere: { select: { id: true, nom: true } } } } },
            },
          },
        },
      },
    }),
  ])

  // Noms des encadrants pour le graphique « projets par encadrant ».
  const encadrantIds = parEncadrantBrut.map((e) => e.encadrantId)
  const nomsEncadrants = await prisma.user.findMany({
    where: { id: { in: encadrantIds } },
    select: { id: true, nomComplet: true },
  })
  const nomParId = new Map(nomsEncadrants.map((u) => [u.id, u.nomComplet]))

  // Agrégations par filière / classe côté serveur.
  const parFiliereMap = new Map<string, { nom: string; count: number }>()
  const parClasseMap = new Map<string, { nom: string; count: number }>()
  for (const p of projetsScopes) {
    const classe = p.etudiant.inscriptions[0]?.classe
    if (!classe) continue
    const f = parFiliereMap.get(classe.filiere.id) ?? { nom: classe.filiere.nom, count: 0 }
    f.count += 1
    parFiliereMap.set(classe.filiere.id, f)
    const c = parClasseMap.get(classe.id) ?? { nom: classe.nom, count: 0 }
    c.count += 1
    parClasseMap.set(classe.id, c)
  }

  const totalProjets = parStatutBrut.reduce((s, x) => s + x._count._all, 0)

  return {
    role: 'administration' as const,
    filtres,
    totaux: {
      utilisateurs,
      comptesActifs,
      etudiants,
      encadrants,
      projets: totalProjets,
    },
    parStatut: (['soumis', 'valide', 'rejete'] as const).map((statut) => ({
      statut,
      count: parStatutBrut.find((x) => x.statut === statut)?._count._all ?? 0,
    })),
    parEncadrant: parEncadrantBrut
      .map((e) => ({ encadrant: nomParId.get(e.encadrantId) ?? '—', count: e._count._all }))
      .sort((a, b) => b.count - a.count),
    parFiliere: [...parFiliereMap.values()].sort((a, b) => b.count - a.count),
    parClasse: [...parClasseMap.values()].sort((a, b) => b.count - a.count),
    ia: {
      revuesTotal,
      revuesTerminees,
      analysesTotal,
      analysesTerminees,
      tauxReussite:
        revuesTotal + analysesTotal === 0
          ? null
          : Math.round(((revuesTerminees + analysesTerminees) / (revuesTotal + analysesTotal)) * 100),
    },
  }
}

export const statistiquesService = {
  async tableauDeBord(utilisateur: JwtPayload, filtres: FiltresStats) {
    if (utilisateur.role === 'etudiant') return tableauEtudiant(utilisateur.utilisateurId)
    if (utilisateur.role === 'encadrant') return tableauEncadrant(utilisateur.utilisateurId)
    return tableauAdmin(filtres)
  },

  /**
   * Archives (Phase 13) : mêmes agrégats globaux mais **par année académique**,
   * pour comparer une promotion à l'autre. Administration uniquement.
   */
  async archives() {
    const annees = await prisma.projet.findMany({
      distinct: ['anneeAcademique'],
      orderBy: { anneeAcademique: 'desc' },
      select: { anneeAcademique: true },
    })

    const parAnnee = await Promise.all(
      annees.map(async ({ anneeAcademique }) => {
        const [projets, valides, notesValidees, soutenances] = await Promise.all([
          prisma.projet.count({ where: { anneeAcademique } }),
          prisma.projet.count({ where: { anneeAcademique, statut: 'valide' } }),
          prisma.note.count({ where: { statut: 'validee', projet: { anneeAcademique } } }),
          prisma.soutenance.count({ where: { projet: { anneeAcademique } } }),
        ])
        const moyennes = await prisma.note.aggregate({
          where: { statut: 'validee', projet: { anneeAcademique } },
          _avg: { noteFinale: true },
        })
        return {
          anneeAcademique,
          projets,
          projetsValides: valides,
          notesValidees,
          soutenances,
          moyenneNoteFinale:
            moyennes._avg.noteFinale !== null
              ? Math.round(moyennes._avg.noteFinale * 100) / 100
              : null,
        }
      }),
    )

    return { annees: parAnnee }
  },
}
