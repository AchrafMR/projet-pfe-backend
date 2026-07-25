import PDFDocument from 'pdfkit'
import { prisma } from '../config/prisma'
import { env } from '../config/env'
import { AppError } from '../utils/app-error'
import type { JwtPayload } from '../types/api'

const formatDate = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short' })

/** Construit un PDF en mémoire et le renvoie sous forme de Buffer. */
function genererBuffer(construire: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: 'A4' })
    const chunks: Buffer[] = []
    doc.on('data', (c: Buffer) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
    construire(doc)
    doc.end()
  })
}

const COULEUR_PRIMAIRE = '#1E3A8A'
const COULEUR_TEXTE = '#0F172A'
const COULEUR_DOUCE = '#64748B'

export const pdfEvaluationService = {
  /**
   * Génère le PDF du rapport d'évaluation d'un projet.
   *
   * Confidentialité (Phase 6 + 13) :
   * - **étudiant** : uniquement si la note est `validee`, et **jamais** les
   *   analyses IA (revue de code / analyse de rapport) ;
   * - **encadrant assigné / admin** : version **enrichie** avec les analyses IA.
   */
  async generer(projetId: string, utilisateur: JwtPayload): Promise<{ buffer: Buffer; nomFichier: string }> {
    const projet = await prisma.projet.findUnique({
      where: { id: projetId },
      select: {
        id: true,
        titre: true,
        type: true,
        anneeAcademique: true,
        etudiantId: true,
        encadrantId: true,
        etudiant: { select: { nomComplet: true, email: true } },
        encadrant: { select: { nomComplet: true } },
        note: true,
        soutenance: { select: { dateHeure: true, salle: true, statut: true } },
        documents: {
          where: { estCourante: true, type: { in: ['rapport', 'code'] } },
          select: {
            type: true,
            revuesCode: { orderBy: { dateCreation: 'desc' }, take: 1 },
            analysesRapport: { orderBy: { dateCreation: 'desc' }, take: 1 },
          },
        },
      },
    })
    if (!projet) throw AppError.notFound('Projet introuvable.')

    const estEtudiant =
      utilisateur.role === 'etudiant' && projet.etudiantId === utilisateur.utilisateurId
    const estEncadrant =
      utilisateur.role === 'encadrant' && projet.encadrantId === utilisateur.utilisateurId
    const estAdmin = utilisateur.role === 'administration'
    if (!estEtudiant && !estEncadrant && !estAdmin) {
      throw AppError.forbidden("Vous n'avez pas accès à cette évaluation.")
    }

    if (!projet.note) {
      throw AppError.badRequest("Aucune note n'a encore été proposée pour ce projet.")
    }
    // L'étudiant n'accède au PDF que lorsque la note est validée.
    if (estEtudiant && projet.note.statut !== 'validee') {
      throw AppError.forbidden("Votre note n'a pas encore été validée par l'administration.")
    }

    // Les analyses IA n'apparaissent JAMAIS dans la version remise à l'étudiant.
    const avecIA = estEncadrant || estAdmin
    const docRapport = projet.documents.find((d) => d.type === 'rapport')
    const docCode = projet.documents.find((d) => d.type === 'code')
    const analyseRapport = avecIA ? docRapport?.analysesRapport[0] ?? null : null
    const revueCode = avecIA ? docCode?.revuesCode[0] ?? null : null

    const note = projet.note

    const buffer = await genererBuffer((doc) => {
      // En-tête
      doc.fillColor(COULEUR_PRIMAIRE).fontSize(18).text(env.NOM_ETABLISSEMENT, { align: 'left' })
      doc.moveDown(0.3)
      doc.fillColor(COULEUR_TEXTE).fontSize(20).text("Rapport d'évaluation", { align: 'left' })
      doc.moveTo(50, doc.y + 6).lineTo(545, doc.y + 6).strokeColor(COULEUR_PRIMAIRE).stroke()
      doc.moveDown(1)

      const ligne = (label: string, valeur: string) => {
        doc.fillColor(COULEUR_DOUCE).fontSize(10).text(label, { continued: true })
        doc.fillColor(COULEUR_TEXTE).fontSize(11).text(`  ${valeur}`)
        doc.moveDown(0.3)
      }

      ligne('Étudiant :', projet.etudiant.nomComplet)
      ligne('Projet :', projet.titre)
      ligne('Type :', projet.type === 'pfe' ? 'Projet de fin d’études' : 'Stage')
      ligne('Année académique :', projet.anneeAcademique)
      ligne('Encadrant :', projet.encadrant.nomComplet)
      if (projet.soutenance && projet.soutenance.statut !== 'annulee') {
        ligne('Soutenance :', formatDate.format(projet.soutenance.dateHeure))
        ligne('Salle :', projet.soutenance.salle ?? 'à préciser')
      }

      doc.moveDown(0.6)
      doc.fillColor(COULEUR_PRIMAIRE).fontSize(14).text('Notes')
      doc.moveDown(0.3)
      const noteLigne = (label: string, valeur: number | null) => {
        if (valeur === null) return
        doc.fillColor(COULEUR_TEXTE).fontSize(11).text(`${label} : ${valeur} / 20`)
        doc.moveDown(0.2)
      }
      noteLigne('Rapport', note.noteRapport)
      noteLigne('Soutenance', note.noteSoutenance)
      noteLigne('Code', note.noteCode)
      doc.moveDown(0.2)
      doc
        .fillColor(COULEUR_PRIMAIRE)
        .fontSize(14)
        .text(`Note finale : ${note.noteFinale ?? '—'} / 20`)
      doc.fillColor(COULEUR_DOUCE).fontSize(9).text(
        `Statut : ${note.statut === 'validee' ? 'Validée' : note.statut === 'proposee' ? 'Proposée' : 'À corriger'}`,
      )

      if (note.commentaireEncadrant) {
        doc.moveDown(0.6)
        doc.fillColor(COULEUR_PRIMAIRE).fontSize(12).text('Commentaire de l’encadrant')
        doc.moveDown(0.2)
        doc.fillColor(COULEUR_TEXTE).fontSize(10).text(note.commentaireEncadrant, { align: 'justify' })
      }
      if (note.commentaireAdmin) {
        doc.moveDown(0.4)
        doc.fillColor(COULEUR_PRIMAIRE).fontSize(12).text('Commentaire de l’administration')
        doc.moveDown(0.2)
        doc.fillColor(COULEUR_TEXTE).fontSize(10).text(note.commentaireAdmin, { align: 'justify' })
      }

      // Section IA — encadrant / admin uniquement.
      if (avecIA && (analyseRapport || revueCode)) {
        doc.moveDown(0.8)
        doc.moveTo(50, doc.y).lineTo(545, doc.y).strokeColor('#CBD5E1').stroke()
        doc.moveDown(0.4)
        doc.fillColor('#0E7490').fontSize(13).text('Analyses IA — confidentiel (encadrant / administration)')
        doc.fillColor(COULEUR_DOUCE).fontSize(8).text(
          "Ces analyses ne figurent jamais dans la version remise à l'étudiant.",
        )
        doc.moveDown(0.4)

        if (analyseRapport && analyseRapport.statut === 'terminee') {
          doc.fillColor(COULEUR_TEXTE).fontSize(11).text('Analyse du rapport')
          doc.fontSize(10).fillColor(COULEUR_DOUCE).text(
            `Clarté : ${analyseRapport.scoreClarte ?? '—'}/100 · Score global : ${analyseRapport.scoreGlobal ?? '—'}/100`,
          )
          if (analyseRapport.resumeIA) {
            doc.fillColor(COULEUR_TEXTE).fontSize(10).text(analyseRapport.resumeIA, { align: 'justify' })
          }
          doc.moveDown(0.4)
        }
        if (revueCode && revueCode.statut === 'terminee') {
          doc.fillColor(COULEUR_TEXTE).fontSize(11).text('Revue de code')
          doc.fontSize(10).fillColor(COULEUR_DOUCE).text(
            `Qualité : ${revueCode.scoreQualite ?? '—'}/100`,
          )
          if (revueCode.feedbackBonnesPratiques) {
            doc.fillColor(COULEUR_TEXTE).fontSize(10).text(revueCode.feedbackBonnesPratiques, { align: 'justify' })
          }
        }
      }

      doc.moveDown(1)
      doc.fillColor(COULEUR_DOUCE).fontSize(8).text(
        `Document généré le ${formatDate.format(new Date())} — ${env.NOM_ETABLISSEMENT}`,
        { align: 'center' },
      )
    })

    const slug = projet.etudiant.nomComplet.normalize('NFD').replace(/[^\w]+/g, '_')
    return { buffer, nomFichier: `evaluation_${slug}_${projet.anneeAcademique}.pdf` }
  },
}
