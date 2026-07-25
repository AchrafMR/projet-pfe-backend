import nodemailer, { type Transporter } from 'nodemailer'
import { env, smtpConfigure } from '../config/env'

let transporteur: Transporter | null = null

function obtenirTransporteur(): Transporter | null {
  if (!smtpConfigure) return null
  if (!transporteur) {
    transporteur = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    })
  }
  return transporteur
}

/** Aplati un email HTML en texte lisible en console, en gardant les URL des liens. */
function htmlVersTexte(html: string): string {
  return html
    .replace(/<a\s+[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

interface OptionsEmail {
  destinataire: string
  sujet: string
  html: string
}

/**
 * Envoie un email. Si SMTP n'est pas configuré (cas du développement local),
 * le contenu est journalisé en console au lieu d'être envoyé.
 *
 * Un échec d'envoi ne doit jamais faire échouer l'action métier appelante :
 * on journalise et on continue.
 */
export async function envoyerEmail({ destinataire, sujet, html }: OptionsEmail): Promise<void> {
  const transport = obtenirTransporteur()

  if (!transport) {
    // Sans SMTP, le contenu serait inatteignable en développement : on
    // affiche le texte intégral (liens compris) pour que tout parcours par
    // email — reset, identifiants temporaires, notifications — reste testable.
    console.info(`[email:simulé] → ${destinataire} | ${sujet}`)
    console.info(`[email:simulé]   ${htmlVersTexte(html)}`)
    return
  }

  try {
    await transport.sendMail({ from: env.SMTP_FROM, to: destinataire, subject: sujet, html })
  } catch (erreur) {
    console.error(`[email:échec] → ${destinataire} | ${sujet}`, erreur)
  }
}

function gabarit(titre: string, corps: string): string {
  return `
  <div style="font-family:system-ui,sans-serif;max-width:520px;margin:0 auto;color:#0F172A">
    <div style="background:#1E3A8A;color:#fff;padding:20px 24px;border-radius:8px 8px 0 0">
      <strong>PFE Platform</strong>
    </div>
    <div style="border:1px solid #E2E8F0;border-top:0;padding:24px;border-radius:0 0 8px 8px">
      <h2 style="margin:0 0 12px;font-size:18px">${titre}</h2>
      ${corps}
    </div>
  </div>`
}

/**
 * Email de bienvenue à la création d'un compte par l'admin. Si
 * `motDePasseTemporaire` est fourni (cas auto-généré), il est affiché en
 * clair — c'est le seul canal qui le transmet à la personne concernée. S'il
 * est absent (l'admin a choisi le mot de passe lui-même), l'email ne montre
 * aucun mot de passe : l'admin le communique par un autre moyen.
 */
export function envoyerEmailBienvenue(params: {
  destinataire: string
  nomComplet: string
  motDePasseTemporaire?: string
}) {
  return envoyerEmail({
    destinataire: params.destinataire,
    sujet: 'Vos identifiants de connexion — PFE Platform',
    html: gabarit(
      `Bienvenue ${params.nomComplet}`,
      `<p>Votre compte a été créé.</p>
       ${
         params.motDePasseTemporaire
           ? `<p>Voici vos identifiants temporaires :</p>
              <p style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:6px;padding:12px">
                <strong>Email :</strong> ${params.destinataire}<br/>
                <strong>Mot de passe :</strong> ${params.motDePasseTemporaire}
              </p>
              <p>Vous devrez définir un nouveau mot de passe lors de votre première connexion.</p>`
           : `<p>Votre mot de passe temporaire vous sera communiqué par l'administration.
              Vous devrez le changer lors de votre première connexion.</p>`
       }
       <p><a href="${env.URL_FRONTEND}/connexion"
             style="display:inline-block;background:#2563EB;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">
          Se connecter</a></p>`,
    ),
  })
}

/** Email contenant le lien de réinitialisation de mot de passe. */
export function envoyerEmailReinitialisation(params: {
  destinataire: string
  nomComplet: string
  jeton: string
  dureeMinutes: number
}) {
  const lien = `${env.URL_FRONTEND}/reinitialiser-mot-de-passe?jeton=${params.jeton}`
  return envoyerEmail({
    destinataire: params.destinataire,
    sujet: 'Réinitialisation de votre mot de passe — PFE Platform',
    html: gabarit(
      'Réinitialisation de mot de passe',
      `<p>Bonjour ${params.nomComplet},</p>
       <p>Vous avez demandé à réinitialiser votre mot de passe. Ce lien est valable
          ${params.dureeMinutes} minutes et ne peut être utilisé qu'une seule fois.</p>
       <p><a href="${lien}"
             style="display:inline-block;background:#2563EB;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">
          Définir un nouveau mot de passe</a></p>
       <p style="color:#64748B;font-size:13px">
          Si vous n'êtes pas à l'origine de cette demande, ignorez cet email : votre mot de passe reste inchangé.</p>`,
    ),
  })
}

/** Email lié à une réunion : planification, rappel avant l'heure, ou annulation. */
export function envoyerEmailReunion(params: {
  destinataire: string
  nomComplet: string
  titre: string
  dateHeure: string
  lienVisio: string
  projetTitre: string
  variante: 'planifiee' | 'rappel' | 'annulee'
  minutesAvant?: number
}) {
  const sujets = {
    planifiee: `Nouvelle réunion : ${params.titre} — PFE Platform`,
    rappel: `Rappel : ${params.titre} dans ${params.minutesAvant ?? 30} minutes — PFE Platform`,
    annulee: `Réunion annulée : ${params.titre} — PFE Platform`,
  }
  const intros = {
    planifiee: `Une réunion vient d'être planifiée pour le projet « ${params.projetTitre} ».`,
    rappel: `Votre réunion commence dans ${params.minutesAvant ?? 30} minutes.`,
    annulee: `La réunion suivante a été annulée. Aucune action n'est attendue de votre part.`,
  }

  return envoyerEmail({
    destinataire: params.destinataire,
    sujet: sujets[params.variante],
    html: gabarit(
      params.variante === 'annulee' ? 'Réunion annulée' : params.titre,
      `<p>Bonjour ${params.nomComplet},</p>
       <p>${intros[params.variante]}</p>
       <p style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:6px;padding:12px">
         <strong>Réunion :</strong> ${params.titre}<br/>
         <strong>Date :</strong> ${params.dateHeure}
       </p>
       ${
         params.variante === 'annulee'
           ? ''
           : `<p><a href="${params.lienVisio}"
                    style="display:inline-block;background:#2563EB;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">
                 Rejoindre la visioconférence</a></p>`
       }`,
    ),
  })
}

/** Email à l'étudiant lorsque sa note est validée et devient consultable. */
export function envoyerEmailNoteValidee(params: {
  destinataire: string
  nomComplet: string
  projetTitre: string
  noteFinale: number | null
}) {
  return envoyerEmail({
    destinataire: params.destinataire,
    sujet: 'Vos résultats sont disponibles — PFE Platform',
    html: gabarit(
      'Résultats publiés',
      `<p>Bonjour ${params.nomComplet},</p>
       <p>Votre note pour le projet « ${params.projetTitre} » a été validée par l'administration
          et est désormais consultable sur la plateforme.</p>
       ${
         params.noteFinale !== null
           ? `<p style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:6px;padding:12px">
                <strong>Note finale :</strong> ${params.noteFinale} / 20
              </p>`
           : ''
       }
       <p><a href="${env.URL_FRONTEND}/etudiant/resultats"
             style="display:inline-block;background:#2563EB;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">
          Voir mes résultats</a></p>`,
    ),
  })
}

/** Email à l'étudiant et à l'encadrant lors de la planification / modification d'une soutenance. */
export function envoyerEmailSoutenance(params: {
  destinataire: string
  nomComplet: string
  projetTitre: string
  dateHeure: string
  salle: string | null
  variante: 'planifiee' | 'modifiee' | 'annulee' | 'rappel'
}) {
  const sujets = {
    planifiee: `Soutenance planifiée — PFE Platform`,
    modifiee: `Soutenance modifiée — PFE Platform`,
    annulee: `Soutenance annulée — PFE Platform`,
    rappel: `Rappel : soutenance à venir — PFE Platform`,
  }
  const intros = {
    planifiee: `Une soutenance vient d'être planifiée pour le projet « ${params.projetTitre} ».`,
    modifiee: `Les modalités de la soutenance du projet « ${params.projetTitre} » ont été modifiées.`,
    annulee: `La soutenance du projet « ${params.projetTitre} » a été annulée.`,
    rappel: `Rappel : la soutenance du projet « ${params.projetTitre} » approche.`,
  }
  return envoyerEmail({
    destinataire: params.destinataire,
    sujet: sujets[params.variante],
    html: gabarit(
      params.variante === 'annulee' ? 'Soutenance annulée' : 'Soutenance',
      `<p>Bonjour ${params.nomComplet},</p>
       <p>${intros[params.variante]}</p>
       ${
         params.variante === 'annulee'
           ? ''
           : `<p style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:6px;padding:12px">
                <strong>Date :</strong> ${params.dateHeure}<br/>
                <strong>Salle :</strong> ${params.salle ?? 'à préciser'}
              </p>`
       }
       <p><a href="${env.URL_FRONTEND}/connexion"
             style="display:inline-block;background:#2563EB;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">
          Accéder à la plateforme</a></p>`,
    ),
  })
}

/** Email de notification à l'étudiant lors de la validation ou du rejet de son sujet. */
export function envoyerEmailChangementStatutProjet(params: {
  destinataire: string
  nomComplet: string
  titre: string
  statut: 'valide' | 'rejete'
  commentaireEncadrant?: string
}) {
  const estValide = params.statut === 'valide'
  return envoyerEmail({
    destinataire: params.destinataire,
    sujet: estValide
      ? 'Votre sujet a été validé — PFE Platform'
      : 'Votre sujet a été rejeté — PFE Platform',
    html: gabarit(
      estValide ? 'Sujet validé' : 'Sujet à corriger',
      `<p>Bonjour ${params.nomComplet},</p>
       <p>Votre encadrant a ${estValide ? 'validé' : 'rejeté'} le sujet « ${params.titre} ».</p>
       ${
         params.commentaireEncadrant
           ? `<p style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:6px;padding:12px">
                <strong>Commentaire :</strong> ${params.commentaireEncadrant}
              </p>`
           : ''
       }
       ${
         estValide
           ? '<p>Vous pouvez désormais déposer vos documents (rapport, code, présentation).</p>'
           : '<p>Connectez-vous à la plateforme pour corriger votre description et resoumettre.</p>'
       }
       <p><a href="${env.URL_FRONTEND}/etudiant/projet"
             style="display:inline-block;background:#2563EB;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">
          Voir mon projet</a></p>`,
    ),
  })
}
