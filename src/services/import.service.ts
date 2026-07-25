import ExcelJS from 'exceljs'
import type { Prisma } from '../generated/prisma/client'
import { prisma } from '../config/prisma'
import { AppError } from '../utils/app-error'
import { affectationService } from './affectation.service'
import { auditService } from './audit.service'
import { inscriptionService } from './inscription.service'
import { utilisateurService } from './utilisateur.service'

export type TypeImport = 'comptes' | 'affectations'

interface LigneErreur {
  ligne: number
  message: string
}

export interface RapportImport {
  nombreSucces: number
  nombreErreurs: number
  detailErreurs: LigneErreur[]
}

const COLONNES_COMPTES = ['nom', 'prenom', 'email', 'role', 'filiere', 'classe'] as const
const COLONNES_AFFECTATIONS = ['emailEtudiant', 'emailEncadrant'] as const

/**
 * Normalise une cellule en chaîne.
 *
 * `cell.value` n'est pas toujours une chaîne : Excel transforme
 * automatiquement une adresse saisie en lien hypertexte (`{ text, hyperlink }`),
 * le texte mis en forme devient `{ richText: [...] }` et une formule
 * `{ formula, result }`. Sans cette normalisation, une colonne email
 * parfaitement valide à l'écran serait lue comme « [object Object] ».
 */
function lireCellule(cellule: ExcelJS.Cell | undefined): string {
  const valeur = cellule?.value
  if (valeur === null || valeur === undefined) return ''
  if (typeof valeur === 'string') return valeur.trim()
  if (typeof valeur === 'number' || typeof valeur === 'boolean') return String(valeur).trim()
  if (valeur instanceof Date) return valeur.toISOString()

  if (typeof valeur === 'object') {
    const objet = valeur as unknown as Record<string, unknown>
    if (typeof objet.text === 'string') return objet.text.trim()
    if (Array.isArray(objet.richText)) {
      return objet.richText.map((p: { text?: string }) => p.text ?? '').join('').trim()
    }
    if (objet.result !== undefined && objet.result !== null) return String(objet.result).trim()
  }
  return ''
}

/** Ligne entièrement vide : Excel en laisse traîner en fin de feuille. */
function ligneVide(valeurs: string[]): boolean {
  return valeurs.every((v) => v === '')
}

function styliserEntetes(feuille: ExcelJS.Worksheet) {
  const entete = feuille.getRow(1)
  entete.font = { bold: true, color: { argb: 'FFFFFFFF' } }
  entete.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } }
  entete.height = 22
  entete.alignment = { vertical: 'middle' }
}

async function classeur(): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'PFE Platform'
  wb.created = new Date()
  return wb
}

export const importService = {
  /** Modèle vierge pour l'import de comptes, avec une ligne d'exemple. */
  async modeleComptes(): Promise<Buffer> {
    const wb = await classeur()
    const feuille = wb.addWorksheet('Comptes')

    feuille.columns = [
      { header: 'nom', key: 'nom', width: 20 },
      { header: 'prenom', key: 'prenom', width: 20 },
      { header: 'email', key: 'email', width: 34 },
      { header: 'role', key: 'role', width: 14 },
      { header: 'filiere', key: 'filiere', width: 26 },
      { header: 'classe', key: 'classe', width: 18 },
    ]
    styliserEntetes(feuille)

    feuille.addRow({
      nom: 'Bennani',
      prenom: 'Salma',
      email: 'salma.bennani@exemple.com',
      role: 'etudiant',
      filiere: 'Génie Logiciel',
      classe: 'GL3-A',
    })
    feuille.addRow({
      nom: 'Alaoui',
      prenom: 'Youssef',
      email: 'youssef.alaoui@exemple.com',
      role: 'encadrant',
      filiere: '',
      classe: '',
    })

    const notice = wb.addWorksheet('Mode d’emploi')
    notice.columns = [{ width: 110 }]
    notice.addRows([
      ['Remplissez la feuille « Comptes », une ligne par personne, puis importez ce fichier.'],
      [''],
      ['role     : « etudiant » ou « encadrant » uniquement (les comptes administration ne s’importent pas).'],
      ['filiere  : nom exact d’une filière existante. Requis seulement pour un étudiant rattaché à une classe.'],
      ['classe   : nom exact d’une classe existante de cette filière, pour l’année choisie au moment de l’import.'],
      ['           Laissez filiere et classe vides pour créer le compte sans inscription.'],
      [''],
      ['Les deux lignes d’exemple de la feuille « Comptes » sont à remplacer par vos données.'],
      ['Une ligne en erreur n’empêche pas les autres d’être importées : un rapport détaillé est affiché.'],
      ['Un email déjà utilisé est rejeté — un import ne modifie jamais un compte existant.'],
    ])
    notice.getRow(1).font = { bold: true }

    return Buffer.from((await wb.xlsx.writeBuffer()) as unknown as ArrayBuffer)
  },

  /** Modèle vierge pour l'import d'affectations étudiant → encadrant. */
  async modeleAffectations(): Promise<Buffer> {
    const wb = await classeur()
    const feuille = wb.addWorksheet('Affectations')

    feuille.columns = [
      { header: 'emailEtudiant', key: 'emailEtudiant', width: 34 },
      { header: 'emailEncadrant', key: 'emailEncadrant', width: 34 },
    ]
    styliserEntetes(feuille)

    feuille.addRow({
      emailEtudiant: 'salma.bennani@exemple.com',
      emailEncadrant: 'youssef.alaoui@exemple.com',
    })

    const notice = wb.addWorksheet('Mode d’emploi')
    notice.columns = [{ width: 110 }]
    notice.addRows([
      ['Une ligne par affectation. Les deux comptes doivent déjà exister et être actifs.'],
      [''],
      ['L’année académique est choisie au moment de l’import, elle ne figure pas dans le fichier.'],
      ['Réaffecter un étudiant clôture automatiquement son affectation précédente (conservée en historique).'],
    ])
    notice.getRow(1).font = { bold: true }

    return Buffer.from((await wb.xlsx.writeBuffer()) as unknown as ArrayBuffer)
  },

  /**
   * Importe des comptes depuis un classeur Excel.
   *
   * Traitement **ligne par ligne et indépendant** : aucune transaction globale,
   * une ligne fautive n'annule jamais les précédentes. La création passe par
   * `utilisateurService` / `inscriptionService` — donc mot de passe temporaire,
   * email de bienvenue et audit suivent exactement les mêmes règles qu'une
   * création manuelle, et un email déjà pris est rejeté sans rien modifier.
   */
  async importerComptes(
    fichier: { buffer: Buffer; originalname: string },
    anneeAcademique: string,
    auteurId: string,
  ): Promise<RapportImport> {
    const feuille = await ouvrirFeuille(fichier.buffer, COLONNES_COMPTES)
    const erreurs: LigneErreur[] = []
    let succes = 0

    const lignes = lireLignes(feuille, COLONNES_COMPTES)

    for (const { numero, valeurs } of lignes) {
      const [nom, prenom, email, role, filiere, classe] = valeurs

      try {
        if (!nom || !prenom) throw new Error('Nom et prénom sont obligatoires.')
        if (!email) throw new Error('Email manquant.')

        const emailNormalise = email.toLowerCase()
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNormalise)) {
          throw new Error(`Adresse email invalide : « ${email} ».`)
        }

        const roleNormalise = role.toLowerCase()
        if (roleNormalise !== 'etudiant' && roleNormalise !== 'encadrant') {
          throw new Error(
            `Rôle « ${role} » invalide : attendu « etudiant » ou « encadrant ».`,
          )
        }

        if (roleNormalise === 'encadrant' && (filiere || classe)) {
          throw new Error('Un encadrant ne peut pas être rattaché à une filière ou une classe.')
        }
        if (Boolean(filiere) !== Boolean(classe)) {
          throw new Error('Filière et classe vont ensemble : renseignez les deux, ou aucune.')
        }

        // Classe résolue AVANT la création : inutile de créer un compte que
        // l'on ne saura pas inscrire ensuite.
        let classeId: string | null = null
        if (classe) {
          const trouvee = await prisma.classe.findFirst({
            where: {
              nom: classe,
              anneeAcademique,
              estActive: true,
              filiere: { nom: filiere, estActive: true },
            },
            select: { id: true },
          })
          if (!trouvee) {
            throw new Error(
              `Aucune classe active « ${classe} » en filière « ${filiere} » pour ${anneeAcademique}.`,
            )
          }
          classeId = trouvee.id
        }

        const utilisateur = await utilisateurService.creer(
          {
            email: emailNormalise,
            nomComplet: `${prenom} ${nom}`.replace(/\s+/g, ' ').trim(),
            role: roleNormalise,
          },
          auteurId,
        )

        if (classeId) {
          await inscriptionService.creer({ etudiantId: utilisateur.id, classeId }, auteurId)
        }

        succes++
      } catch (erreur) {
        erreurs.push({ ligne: numero, message: messageLisible(erreur) })
      }
    }

    await tracerImport(fichier.originalname, 'comptes', succes, erreurs, auteurId)
    return { nombreSucces: succes, nombreErreurs: erreurs.length, detailErreurs: erreurs }
  },

  /** Importe des affectations étudiant → encadrant pour une année donnée. */
  async importerAffectations(
    fichier: { buffer: Buffer; originalname: string },
    anneeAcademique: string,
    auteurId: string,
  ): Promise<RapportImport> {
    const feuille = await ouvrirFeuille(fichier.buffer, COLONNES_AFFECTATIONS)
    const erreurs: LigneErreur[] = []
    let succes = 0

    for (const { numero, valeurs } of lireLignes(feuille, COLONNES_AFFECTATIONS)) {
      const [emailEtudiant, emailEncadrant] = valeurs

      try {
        if (!emailEtudiant || !emailEncadrant) {
          throw new Error('Les deux emails sont obligatoires.')
        }

        const [etudiant, encadrant] = await Promise.all([
          prisma.user.findUnique({ where: { email: emailEtudiant.toLowerCase() } }),
          prisma.user.findUnique({ where: { email: emailEncadrant.toLowerCase() } }),
        ])

        if (!etudiant) throw new Error(`Aucun compte avec l'email « ${emailEtudiant} ».`)
        if (!encadrant) throw new Error(`Aucun compte avec l'email « ${emailEncadrant} ».`)

        await affectationService.creer(
          { etudiantId: etudiant.id, encadrantId: encadrant.id, anneeAcademique },
          auteurId,
        )
        succes++
      } catch (erreur) {
        erreurs.push({ ligne: numero, message: messageLisible(erreur) })
      }
    }

    await tracerImport(fichier.originalname, 'affectations', succes, erreurs, auteurId)
    return { nombreSucces: succes, nombreErreurs: erreurs.length, detailErreurs: erreurs }
  },

  /** Historique des imports, plus récents d'abord. */
  async historique() {
    return prisma.importHistorique.findMany({
      orderBy: { dateImport: 'desc' },
      take: 50,
      include: { auteur: { select: { id: true, nomComplet: true, email: true } } },
    })
  },
}

/** Ouvre la première feuille et vérifie que les en-têtes attendus sont présents. */
async function ouvrirFeuille(
  buffer: Buffer,
  colonnes: readonly string[],
): Promise<ExcelJS.Worksheet> {
  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(buffer as unknown as ArrayBuffer)
  } catch {
    throw AppError.badRequest('Fichier illisible : vérifiez qu’il s’agit bien d’un .xlsx valide.')
  }

  const feuille = wb.worksheets[0]
  if (!feuille) throw AppError.badRequest('Le classeur ne contient aucune feuille.')

  const entetes = colonnes.map((_, index) =>
    lireCellule(feuille.getRow(1).getCell(index + 1)).toLowerCase(),
  )
  const attendues = colonnes.map((c) => c.toLowerCase())

  if (attendues.some((attendue, index) => entetes[index] !== attendue)) {
    throw AppError.badRequest(
      `En-têtes incorrects. Attendu : ${colonnes.join(', ')}. Repartez du modèle téléchargeable.`,
    )
  }

  return feuille
}

/** Lignes de données (à partir de la 2), vides ignorées. */
function lireLignes(feuille: ExcelJS.Worksheet, colonnes: readonly string[]) {
  const lignes: { numero: number; valeurs: string[] }[] = []

  feuille.eachRow((row, numero) => {
    if (numero === 1) return
    const valeurs = colonnes.map((_, index) => lireCellule(row.getCell(index + 1)))
    if (!ligneVide(valeurs)) lignes.push({ numero, valeurs })
  })

  return lignes
}

/**
 * Message destiné à l'admin qui corrigera son fichier.
 * Les `AppError` des services (« Un compte existe déjà avec l'email… ») sont
 * déjà rédigées pour un humain : on les reprend telles quelles.
 */
function messageLisible(erreur: unknown): string {
  if (erreur instanceof AppError || erreur instanceof Error) return erreur.message
  return 'Erreur inattendue sur cette ligne.'
}

async function tracerImport(
  nomFichier: string,
  type: TypeImport,
  nombreSucces: number,
  erreurs: LigneErreur[],
  auteurId: string,
) {
  const trace = await prisma.importHistorique.create({
    data: {
      effectuePar: auteurId,
      nomFichier,
      type,
      nombreSucces,
      nombreErreurs: erreurs.length,
      detailErreurs: erreurs as unknown as Prisma.InputJsonValue,
    },
  })

  await auditService.tracer({
    utilisateurId: auteurId,
    action: type === 'comptes' ? 'import_comptes' : 'import_affectations',
    typeCible: 'import',
    idCible: trace.id,
    metadonnees: { nomFichier, nombreSucces, nombreErreurs: erreurs.length },
  })
}
