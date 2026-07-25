/**
 * Vérification des critères de validation de la Phase 2.
 * Lancer le backend, puis : npx tsx scripts/verif-phase2.ts
 */
const BASE = 'http://localhost:5000/api'

let echecs = 0
let jetonAdmin = ''
let jetonEtudiant = ''

function verifier(intitule: string, condition: boolean, detail = '') {
  if (!condition) echecs++
  console.log(`${condition ? 'OK   ' : 'ECHEC'} ${intitule}${detail ? ` — ${detail}` : ''}`)
}

async function appel(
  methode: string,
  chemin: string,
  options: { jeton?: string; corps?: unknown } = {},
) {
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
  const r = await appel('POST', '/auth/connexion', {
    corps: { email, motDePasse: 'Password123' },
  })
  return (r.data as { accessToken: string }).accessToken
}

async function main() {
  const suffixe = Date.now().toString().slice(-6)

  jetonAdmin = await connexion('admin@pfe.local')
  jetonEtudiant = await connexion('etudiant@pfe.local')

  console.log('\n=== Cloisonnement des rôles ===')
  for (const [chemin, libelle] of [
    ['/filieres', 'filières'],
    ['/classes', 'classes'],
    ['/affectations', 'affectations'],
    ['/journal-audit', 'journal d’audit'],
    ['/utilisateurs', 'liste des utilisateurs'],
  ] as const) {
    const r = await appel('GET', chemin, { jeton: jetonEtudiant })
    verifier(`étudiant refusé sur ${libelle}`, r.statut === 403, r.error?.code)
  }
  const sansJeton = await appel('GET', '/filieres')
  verifier('non authentifié refusé', sansJeton.statut === 401, sansJeton.error?.code)

  console.log('\n=== Filière → classe → étudiant inscrit ===')
  const cFiliere = await appel('POST', '/filieres', {
    jeton: jetonAdmin,
    corps: { nom: `Génie Logiciel ${suffixe}`, description: 'Filière de test' },
  })
  verifier('création filière', cFiliere.statut === 201)
  const filiereId = (cFiliere.data?.filiere as { id: string }).id

  const cDoublon = await appel('POST', '/filieres', {
    jeton: jetonAdmin,
    corps: { nom: `Génie Logiciel ${suffixe}` },
  })
  verifier('filière en doublon refusée', cDoublon.statut === 409, cDoublon.error?.code)

  const cClasse = await appel('POST', '/classes', {
    jeton: jetonAdmin,
    corps: { filiereId, nom: 'GL3-A', anneeAcademique: '2025-2026' },
  })
  verifier('création classe', cClasse.statut === 201)
  const classeId = (cClasse.data?.classe as { id: string }).id

  const anneeInvalide = await appel('POST', '/classes', {
    jeton: jetonAdmin,
    corps: { filiereId, nom: 'GL3-B', anneeAcademique: '2025-2030' },
  })
  verifier('année académique incohérente refusée', anneeInvalide.statut === 400)

  const cEtudiant = await appel('POST', '/utilisateurs', {
    jeton: jetonAdmin,
    corps: { email: `etu.${suffixe}@pfe.local`, nomComplet: 'Étudiant Test', role: 'etudiant' },
  })
  verifier('création compte étudiant', cEtudiant.statut === 201)
  const etudiantId = (cEtudiant.data?.utilisateur as { id: string; doitChangerMotDePasse: boolean }).id
  verifier(
    'compte créé en « doit changer son mot de passe »',
    (cEtudiant.data?.utilisateur as { doitChangerMotDePasse: boolean }).doitChangerMotDePasse === true,
  )

  const emailDoublon = await appel('POST', '/utilisateurs', {
    jeton: jetonAdmin,
    corps: { email: `etu.${suffixe}@pfe.local`, nomComplet: 'Doublon', role: 'etudiant' },
  })
  verifier('email en doublon refusé', emailDoublon.statut === 409, emailDoublon.error?.code)

  const roleAdminRefuse = await appel('POST', '/utilisateurs', {
    jeton: jetonAdmin,
    corps: { email: `adm.${suffixe}@pfe.local`, nomComplet: 'X', role: 'administration' },
  })
  verifier('création d’un compte administration refusée', roleAdminRefuse.statut === 400)

  const cInscription = await appel('POST', '/inscriptions', {
    jeton: jetonAdmin,
    corps: { etudiantId, classeId },
  })
  verifier('inscription en classe', cInscription.statut === 201)

  console.log('\n=== Filtrage par classe ===')
  const parClasse = await appel('GET', `/utilisateurs?classeId=${classeId}`, { jeton: jetonAdmin })
  const listeClasse = parClasse.data as { utilisateurs: { id: string }[]; total: number }
  verifier(
    'liste filtrée par classe ne contient que l’étudiant inscrit',
    listeClasse.total === 1 && listeClasse.utilisateurs[0].id === etudiantId,
    `total = ${listeClasse.total}`,
  )

  const parFiliere = await appel('GET', `/utilisateurs?filiereId=${filiereId}`, { jeton: jetonAdmin })
  verifier(
    'liste filtrée par filière',
    (parFiliere.data as { total: number }).total === 1,
  )

  console.log('\n=== Encadrant, affectation et réaffectation ===')
  const cEnc1 = await appel('POST', '/utilisateurs', {
    jeton: jetonAdmin,
    corps: { email: `enc1.${suffixe}@pfe.local`, nomComplet: 'Encadrant Un', role: 'encadrant' },
  })
  const cEnc2 = await appel('POST', '/utilisateurs', {
    jeton: jetonAdmin,
    corps: { email: `enc2.${suffixe}@pfe.local`, nomComplet: 'Encadrant Deux', role: 'encadrant' },
  })
  const encadrant1 = (cEnc1.data?.utilisateur as { id: string }).id
  const encadrant2 = (cEnc2.data?.utilisateur as { id: string }).id

  const aff1 = await appel('POST', '/affectations', {
    jeton: jetonAdmin,
    corps: { etudiantId, encadrantId: encadrant1, anneeAcademique: '2025-2026' },
  })
  verifier('affectation étudiant → encadrant', aff1.statut === 201)

  const mauvaisRole = await appel('POST', '/affectations', {
    jeton: jetonAdmin,
    corps: { etudiantId, encadrantId: etudiantId, anneeAcademique: '2025-2026' },
  })
  verifier('affectation à un non-encadrant refusée', mauvaisRole.statut === 400)

  const aff2 = await appel('POST', '/affectations', {
    jeton: jetonAdmin,
    corps: { etudiantId, encadrantId: encadrant2, anneeAcademique: '2025-2026' },
  })
  verifier('réaffectation acceptée', aff2.statut === 201)

  const actives = await appel('GET', `/affectations?etudiantId=${etudiantId}`, { jeton: jetonAdmin })
  const listeAff = (actives.data as { affectations: { encadrantId: string }[] }).affectations
  verifier(
    'une seule affectation active après réaffectation',
    listeAff.length === 1 && listeAff[0].encadrantId === encadrant2,
    `${listeAff.length} active(s)`,
  )

  const historique = await appel('GET', `/affectations?etudiantId=${etudiantId}&inclureHistorique=true`, {
    jeton: jetonAdmin,
  })
  verifier(
    'historique conservé',
    (historique.data as { affectations: unknown[] }).affectations.length >= 1,
  )

  console.log('\n=== Désactivation ===')
  const desactive = await appel('PATCH', `/utilisateurs/${etudiantId}/activation`, {
    jeton: jetonAdmin,
    corps: { estActif: false },
  })
  verifier('désactivation du compte', desactive.statut === 200)

  const connexionBloquee = await fetch(`${BASE}/auth/connexion`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: `etu.${suffixe}@pfe.local`, motDePasse: 'peu-importe' }),
  })
  const corpsBloque = (await connexionBloquee.json()) as { error?: { code: string } }
  verifier(
    'compte désactivé ne peut plus se connecter',
    connexionBloquee.status === 403 && corpsBloque.error?.code === 'COMPTE_DESACTIVE',
    corpsBloque.error?.code,
  )

  const toujoursVisible = await appel('GET', `/utilisateurs/${etudiantId}`, { jeton: jetonAdmin })
  verifier('historique du compte désactivé reste visible pour l’admin', toujoursVisible.statut === 200)

  const autoDesactivation = await appel('PATCH', '/utilisateurs/self/activation', {
    jeton: jetonAdmin,
    corps: { estActif: false },
  })
  verifier('id invalide rejeté proprement', autoDesactivation.statut === 400)

  console.log('\n=== Archivage protégé ===')
  const archiveFiliere = await appel('PATCH', `/filieres/${filiereId}`, {
    jeton: jetonAdmin,
    corps: { estActive: false },
  })
  verifier(
    'archivage refusé tant que la filière porte des classes actives',
    archiveFiliere.statut === 409,
    archiveFiliere.error?.code,
  )

  console.log('\n=== Journal d’audit ===')
  const audit = await appel('GET', `/journal-audit?typeCible=utilisateur&idCible=${etudiantId}`, {
    jeton: jetonAdmin,
  })
  const entrees = (audit.data as { entrees: { action: string }[] }).entrees
  const actions = entrees.map((e) => e.action)
  verifier('création tracée', actions.includes('creation_compte'), actions.join(', '))
  verifier('désactivation tracée', actions.includes('desactivation_compte'))

  const auditAffectation = await appel('GET', '/journal-audit?typeCible=affectation', {
    jeton: jetonAdmin,
  })
  const actionsAff = (auditAffectation.data as { entrees: { action: string }[] }).entrees.map(
    (e) => e.action,
  )
  verifier('réaffectation tracée', actionsAff.includes('reaffectation'))

  console.log(
    echecs === 0
      ? '\nTous les critères de la Phase 2 sont validés.'
      : `\n${echecs} vérification(s) en échec.`,
  )
  process.exit(echecs === 0 ? 0 : 1)
}

void main()
