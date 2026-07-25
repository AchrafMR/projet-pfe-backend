/**
 * Vérification des critères de validation de la Phase 12 (import Excel).
 * Lancer le backend, puis : npx tsx scripts/verif-phase12.ts
 *
 * Les classeurs sont générés puis envoyés en multipart : le parsing serveur
 * est exercé pour de vrai, y compris le cas piégeux d'un email transformé en
 * lien hypertexte par Excel.
 */
import ExcelJS from 'exceljs'
import { prisma } from '../src/config/prisma'

const BASE = 'http://localhost:5000/api'

let echecs = 0

function verifier(intitule: string, condition: boolean, detail = '') {
  if (!condition) echecs++
  console.log(`${condition ? 'OK   ' : 'ECHEC'} ${intitule}${detail ? ` — ${detail}` : ''}`)
}

async function appel(methode: string, chemin: string, options: { jeton?: string; corps?: unknown } = {}) {
  const rep = await fetch(`${BASE}${chemin}`, {
    method: methode,
    headers: {
      'Content-Type': 'application/json',
      ...(options.jeton && { Authorization: `Bearer ${options.jeton}` }),
    },
    ...(options.corps !== undefined && { body: JSON.stringify(options.corps) }),
  })
  const json = (await rep.json()) as {
    success: boolean
    data?: Record<string, unknown>
    error?: { code: string; message: string }
  }
  return { statut: rep.status, ...json }
}

async function connexion(email: string) {
  const r = await appel('POST', '/auth/connexion', { corps: { email, motDePasse: 'Password123' } })
  return (r.data as { accessToken: string }).accessToken
}

interface RapportImport {
  nombreSucces: number
  nombreErreurs: number
  detailErreurs: { ligne: number; message: string }[]
}

/** Envoie un classeur en multipart, comme le ferait le navigateur. */
async function televerser(
  chemin: string,
  jeton: string,
  buffer: Buffer,
  nomFichier: string,
  anneeAcademique: string,
) {
  const form = new FormData()
  form.append('anneeAcademique', anneeAcademique)
  form.append(
    'fichier',
    new Blob([new Uint8Array(buffer)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    nomFichier,
  )

  const rep = await fetch(`${BASE}${chemin}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${jeton}` },
    body: form,
  })
  const json = (await rep.json()) as {
    success: boolean
    data?: { rapport: RapportImport }
    error?: { code: string; message: string }
  }
  return { statut: rep.status, ...json }
}

/** Construit un classeur à partir d'en-têtes et de lignes brutes. */
async function construireClasseur(entetes: string[], lignes: unknown[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  const feuille = wb.addWorksheet('Feuille')
  feuille.addRow(entetes)
  lignes.forEach((ligne) => feuille.addRow(ligne))
  return Buffer.from((await wb.xlsx.writeBuffer()) as unknown as ArrayBuffer)
}

const ENTETES_COMPTES = ['nom', 'prenom', 'email', 'role', 'filiere', 'classe']
const ANNEE = '2025-2026'

async function main() {
  const suffixe = Date.now().toString().slice(-6)
  const jetonAdmin = await connexion('admin.scripts@pfe.local')

  console.log('\n=== Préparation : filière et classe ===')
  const nomFiliere = `Filière Import ${suffixe}`
  const filiere = (
    await appel('POST', '/filieres', { jeton: jetonAdmin, corps: { nom: nomFiliere } })
  ).data!.filiere as { id: string }
  const nomClasse = `IMP-${suffixe}`
  await appel('POST', '/classes', {
    jeton: jetonAdmin,
    corps: { filiereId: filiere.id, nom: nomClasse, anneeAcademique: ANNEE },
  })

  console.log('\n=== Modèles Excel téléchargeables ===')
  for (const [chemin, intitule] of [
    ['/import/modele-comptes', 'comptes'],
    ['/import/modele-affectations', 'affectations'],
  ] as const) {
    const rep = await fetch(`${BASE}${chemin}`, { headers: { Authorization: `Bearer ${jetonAdmin}` } })
    const buffer = Buffer.from(await rep.arrayBuffer())
    // Un .xlsx est une archive ZIP : les deux premiers octets valent « PK ».
    const estXlsx = buffer[0] === 0x50 && buffer[1] === 0x4b
    verifier(`le modèle ${intitule} se télécharge et est un vrai .xlsx`, rep.status === 200 && estXlsx)

    // Relu par exceljs : prouve que le fichier livré est réellement exploitable.
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(buffer as unknown as ArrayBuffer)
    const premiere = wb.worksheets[0]
    verifier(
      `le modèle ${intitule} a des en-têtes lisibles`,
      typeof premiere?.getRow(1).getCell(1).value === 'string',
    )
  }

  const modeleRefuse = await fetch(`${BASE}/import/modele-comptes`)
  verifier('les modèles exigent une authentification (401)', modeleRefuse.status === 401)

  console.log('\n=== Critère principal : 10 lignes dont 1 invalide → 9 comptes ===')
  const lignesDix = Array.from({ length: 10 }, (_, i) => {
    const n = i + 1
    // La ligne 5 du fichier (index 4) porte un rôle invalide.
    const role = n === 5 ? 'professeur' : 'etudiant'
    return [`Nom${n}`, `Prenom${n}`, `dix.${n}.${suffixe}@pfe.local`, role, nomFiliere, nomClasse]
  })

  const importDix = await televerser(
    '/import/comptes',
    jetonAdmin,
    await construireClasseur(ENTETES_COMPTES, lignesDix),
    'dix-lignes.xlsx',
    ANNEE,
  )
  const rapportDix = importDix.data!.rapport
  verifier('import accepté (200)', importDix.statut === 200, importDix.error?.message)
  verifier('9 comptes créés', rapportDix.nombreSucces === 9, `${rapportDix.nombreSucces}`)
  verifier('1 ligne en erreur', rapportDix.nombreErreurs === 1, `${rapportDix.nombreErreurs}`)
  verifier(
    'la ligne fautive est identifiée (ligne 6 du classeur = 5e donnée)',
    rapportDix.detailErreurs[0]?.ligne === 6,
    `ligne ${rapportDix.detailErreurs[0]?.ligne}`,
  )
  verifier(
    'le message d’erreur est précis et actionnable',
    /professeur/.test(rapportDix.detailErreurs[0]?.message ?? ''),
    rapportDix.detailErreurs[0]?.message,
  )

  const creesEnBase = await prisma.user.count({
    where: { email: { startsWith: `dix.`, endsWith: `${suffixe}@pfe.local` } },
  })
  verifier('9 comptes réellement présents en base', creesEnBase === 9, `${creesEnBase}`)

  const inscrits = await prisma.inscription.count({
    where: { etudiant: { email: { endsWith: `${suffixe}@pfe.local` } }, estActive: true },
  })
  verifier('les 9 étudiants sont inscrits dans la classe', inscrits === 9, `${inscrits}`)

  console.log('\n=== Un import ne modifie jamais un compte existant ===')
  const emailExistant = `dix.1.${suffixe}@pfe.local`
  const avant = await prisma.user.findUnique({
    where: { email: emailExistant },
    select: { nomComplet: true, motDePasse: true },
  })

  const importDoublon = await televerser(
    '/import/comptes',
    jetonAdmin,
    await construireClasseur(ENTETES_COMPTES, [
      ['AutreNom', 'AutrePrenom', emailExistant, 'etudiant', nomFiliere, nomClasse],
    ]),
    'doublon.xlsx',
    ANNEE,
  )
  const rapportDoublon = importDoublon.data!.rapport
  verifier('la ligne en doublon est rejetée', rapportDoublon.nombreErreurs === 1)
  verifier(
    'le message parle d’email déjà utilisé',
    /existe déjà/i.test(rapportDoublon.detailErreurs[0]?.message ?? ''),
    rapportDoublon.detailErreurs[0]?.message,
  )

  const apres = await prisma.user.findUnique({
    where: { email: emailExistant },
    select: { nomComplet: true, motDePasse: true },
  })
  verifier('le nom du compte existant est inchangé', avant?.nomComplet === apres?.nomComplet)
  verifier('son mot de passe est inchangé', avant?.motDePasse === apres?.motDePasse)

  console.log('\n=== Validation ligne par ligne ===')
  const casInvalides = await televerser(
    '/import/comptes',
    jetonAdmin,
    await construireClasseur(ENTETES_COMPTES, [
      ['', 'SansNom', `a.${suffixe}@pfe.local`, 'etudiant', '', ''],
      ['Nom', 'Prenom', 'pas-un-email', 'etudiant', '', ''],
      ['Nom', 'Prenom', `b.${suffixe}@pfe.local`, 'administration', '', ''],
      ['Nom', 'Prenom', `c.${suffixe}@pfe.local`, 'etudiant', nomFiliere, 'CLASSE-INEXISTANTE'],
      ['Nom', 'Prenom', `d.${suffixe}@pfe.local`, 'encadrant', nomFiliere, nomClasse],
      ['Nom', 'Prenom', `e.${suffixe}@pfe.local`, 'etudiant', nomFiliere, ''],
      ['Valide', 'Ligne', `valide.${suffixe}@pfe.local`, 'encadrant', '', ''],
    ]),
    'cas-invalides.xlsx',
    ANNEE,
  )
  const rapportInvalides = casInvalides.data!.rapport
  verifier('6 lignes en erreur, 1 valide', rapportInvalides.nombreErreurs === 6 && rapportInvalides.nombreSucces === 1,
    `${rapportInvalides.nombreErreurs} erreurs / ${rapportInvalides.nombreSucces} succès`)

  const messages = rapportInvalides.detailErreurs.map((e) => e.message).join(' | ')
  verifier('nom manquant détecté', /nom et prénom/i.test(messages))
  verifier('email invalide détecté', /email invalide/i.test(messages))
  verifier('rôle administration refusé', /administration|invalide/i.test(messages))
  verifier('classe inexistante détectée', /aucune classe active/i.test(messages))
  verifier('encadrant avec classe refusé', /encadrant ne peut pas/i.test(messages))
  verifier('filière sans classe refusée', /vont ensemble/i.test(messages))
  verifier(
    'la ligne valide au milieu des erreurs est bien créée',
    (await prisma.user.count({ where: { email: `valide.${suffixe}@pfe.local` } })) === 1,
  )

  console.log('\n=== Email transformé en lien hypertexte par Excel ===')
  // Cas réel : Excel convertit une adresse saisie en objet { text, hyperlink }.
  const wbLien = new ExcelJS.Workbook()
  const feuilleLien = wbLien.addWorksheet('Feuille')
  feuilleLien.addRow(ENTETES_COMPTES)
  const emailLien = `hyper.${suffixe}@pfe.local`
  const ligneLien = feuilleLien.addRow(['Hyper', 'Lien', '', 'encadrant', '', ''])
  ligneLien.getCell(3).value = { text: emailLien, hyperlink: `mailto:${emailLien}` }

  const importLien = await televerser(
    '/import/comptes',
    jetonAdmin,
    Buffer.from((await wbLien.xlsx.writeBuffer()) as unknown as ArrayBuffer),
    'hyperlien.xlsx',
    ANNEE,
  )
  verifier(
    'un email en lien hypertexte est lu correctement',
    importLien.data!.rapport.nombreSucces === 1,
    importLien.data!.rapport.detailErreurs[0]?.message,
  )
  verifier(
    'le compte correspondant existe',
    (await prisma.user.count({ where: { email: emailLien } })) === 1,
  )

  console.log('\n=== Fichiers mal formés ===')
  const mauvaisEntetes = await televerser(
    '/import/comptes',
    jetonAdmin,
    await construireClasseur(['prenom', 'nom', 'mail', 'role', 'filiere', 'classe'], []),
    'mauvais-entetes.xlsx',
    ANNEE,
  )
  verifier('des en-têtes incorrects sont refusés (400)', mauvaisEntetes.statut === 400, mauvaisEntetes.error?.message)

  const sansAnnee = await (async () => {
    const form = new FormData()
    form.append('fichier', new Blob([new Uint8Array(await construireClasseur(ENTETES_COMPTES, []))]), 'x.xlsx')
    const rep = await fetch(`${BASE}/import/comptes`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${jetonAdmin}` },
      body: form,
    })
    return rep.status
  })()
  verifier('l’année académique est obligatoire (400)', sansAnnee === 400, `${sansAnnee}`)

  console.log('\n=== Import d’affectations ===')
  const importAffectations = await televerser(
    '/import/affectations',
    jetonAdmin,
    await construireClasseur(
      ['emailEtudiant', 'emailEncadrant'],
      [
        [`dix.1.${suffixe}@pfe.local`, `valide.${suffixe}@pfe.local`],
        [`dix.2.${suffixe}@pfe.local`, `valide.${suffixe}@pfe.local`],
        [`inconnu.${suffixe}@pfe.local`, `valide.${suffixe}@pfe.local`],
      ],
    ),
    'affectations.xlsx',
    ANNEE,
  )
  const rapportAff = importAffectations.data!.rapport
  verifier('2 affectations créées, 1 erreur', rapportAff.nombreSucces === 2 && rapportAff.nombreErreurs === 1,
    `${rapportAff.nombreSucces} succès / ${rapportAff.nombreErreurs} erreurs`)
  verifier(
    'l’email inconnu est signalé clairement',
    /aucun compte/i.test(rapportAff.detailErreurs[0]?.message ?? ''),
    rapportAff.detailErreurs[0]?.message,
  )
  const affectationsActives = await prisma.affectation.count({
    where: { etudiant: { email: { endsWith: `${suffixe}@pfe.local` } }, estActive: true },
  })
  verifier('2 affectations actives en base', affectationsActives === 2, `${affectationsActives}`)

  console.log('\n=== Traçabilité et accès ===')
  const historique = await appel('GET', '/import/historique', { jeton: jetonAdmin })
  const imports = (historique.data?.imports as { nomFichier: string; nombreSucces: number }[]) ?? []
  verifier('l’historique liste les imports', imports.some((i) => i.nomFichier === 'dix-lignes.xlsx'))
  verifier(
    'le rapport y est conservé',
    imports.find((i) => i.nomFichier === 'dix-lignes.xlsx')?.nombreSucces === 9,
  )

  const traceAudit = await prisma.journalAudit.count({
    where: { action: 'import_comptes', typeCible: 'import' },
  })
  verifier('l’import est tracé dans le journal d’audit', traceAudit > 0, `${traceAudit} entrée(s)`)

  console.log(
    echecs === 0 ? '\nTous les critères de la Phase 12 sont validés.' : `\n${echecs} vérification(s) en échec.`,
  )
  await prisma.$disconnect()
  process.exit(echecs === 0 ? 0 : 1)
}

void main()
