import { prisma } from '../config/prisma'
import type { JwtPayload } from '../types/api'

/**
 * Vue « Mes étudiants » de l'encadrant. Scopée par les **affectations actives**
 * dont il est l'encadrant : il ne voit jamais un étudiant qui n'est pas le sien.
 * Pour chaque étudiant, on joint sa classe / filière (inscription active) et son
 * projet de l'année (statut, type) — de quoi alimenter un tableau de suivi.
 */
export const encadrantService = {
  async mesEtudiants(utilisateur: JwtPayload) {
    const affectations = await prisma.affectation.findMany({
      where: { encadrantId: utilisateur.utilisateurId, estActive: true },
      orderBy: { dateCreation: 'desc' },
      select: {
        anneeAcademique: true,
        etudiant: {
          select: {
            id: true,
            nomComplet: true,
            email: true,
            estActif: true,
            inscriptions: {
              where: { estActive: true },
              take: 1,
              select: {
                classe: {
                  select: {
                    id: true,
                    nom: true,
                    filiere: { select: { id: true, nom: true } },
                  },
                },
              },
            },
            projetsEtudiant: {
              orderBy: { dateCreation: 'desc' },
              take: 1,
              select: {
                id: true,
                titre: true,
                type: true,
                statut: true,
                statutAnalyseIA: true,
                anneeAcademique: true,
                // Note finale de l'étudiant (affichée telle quelle, sans tenir
                // compte du statut de validation) dans la vue « Mes étudiants ».
                note: { select: { noteFinale: true } },
              },
            },
          },
        },
      },
    })

    return affectations.map((a) => {
      const inscription = a.etudiant.inscriptions[0]
      const projetBrut = a.etudiant.projetsEtudiant[0] ?? null
      const projet = projetBrut
        ? {
            id: projetBrut.id,
            titre: projetBrut.titre,
            type: projetBrut.type,
            statut: projetBrut.statut,
            statutAnalyseIA: projetBrut.statutAnalyseIA,
            anneeAcademique: projetBrut.anneeAcademique,
          }
        : null
      return {
        anneeAcademique: a.anneeAcademique,
        etudiant: {
          id: a.etudiant.id,
          nomComplet: a.etudiant.nomComplet,
          email: a.etudiant.email,
          estActif: a.etudiant.estActif,
        },
        classe: inscription?.classe
          ? { id: inscription.classe.id, nom: inscription.classe.nom }
          : null,
        filiere: inscription?.classe.filiere
          ? { id: inscription.classe.filiere.id, nom: inscription.classe.filiere.nom }
          : null,
        projet,
        noteFinale: projetBrut?.note?.noteFinale ?? null,
      }
    })
  },
}
