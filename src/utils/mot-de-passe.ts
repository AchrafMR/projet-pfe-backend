import bcrypt from 'bcrypt'
import crypto from 'crypto'
import { env } from '../config/env'

/** Hash un mot de passe en clair. Jamais de stockage en clair, nulle part. */
export function hacherMotDePasse(motDePasseClair: string): Promise<string> {
  return bcrypt.hash(motDePasseClair, env.BCRYPT_ROUNDS)
}

/** Compare un mot de passe en clair à son hash. */
export function verifierMotDePasse(motDePasseClair: string, hash: string): Promise<boolean> {
  return bcrypt.compare(motDePasseClair, hash)
}

// Alphabets sans caractères ambigus (0/O, 1/l/I) : ces mots de passe sont
// recopiés à la main depuis un email, la lisibilité évite des appels au support.
const MINUSCULES = 'abcdefghijkmnopqrstuvwxyz'
const MAJUSCULES = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const CHIFFRES = '23456789'

function piocher(alphabet: string): string {
  return alphabet[crypto.randomInt(alphabet.length)]
}

/**
 * Génère un mot de passe temporaire respectant la politique
 * (8+ caractères, au moins une minuscule, une majuscule et un chiffre).
 */
export function genererMotDePasseTemporaire(longueur = 12): string {
  const tous = MINUSCULES + MAJUSCULES + CHIFFRES

  // Un caractère garanti par classe, le reste aléatoire.
  const caracteres = [piocher(MINUSCULES), piocher(MAJUSCULES), piocher(CHIFFRES)]
  while (caracteres.length < longueur) {
    caracteres.push(piocher(tous))
  }

  // Mélange de Fisher-Yates : sans ça, les 3 premières positions seraient prévisibles.
  for (let i = caracteres.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1)
    ;[caracteres[i], caracteres[j]] = [caracteres[j], caracteres[i]]
  }

  return caracteres.join('')
}
