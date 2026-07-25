import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '../src/generated/prisma/client'
import { hacherMotDePasse } from '../src/utils/mot-de-passe'
import { env } from '../src/config/env'

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: env.DATABASE_URL }),
})

/**
 * Comptes de développement — un par rôle.
 * `doitChangerMotDePasse` est mis à false pour pouvoir tester directement les
 * routes métier sans passer par l'écran de changement de mot de passe.
 */
const comptes = [
  {
    email: 'etudiant@pfe.local',
    nomComplet: 'Amine Étudiant',
    role: 'etudiant' as const,
  },
  {
    email: 'encadrant@pfe.local',
    nomComplet: 'Sarah Encadrant',
    role: 'encadrant' as const,
  },
  {
    email: 'admin@pfe.local',
    nomComplet: 'Karim Administration',
    role: 'administration' as const,
  },
  {
    // Réservé aux scripts de vérification (scripts/verif-phase*.ts) : son mot
    // de passe doit rester Password123 même si celui de admin@pfe.local change.
    email: 'admin.scripts@pfe.local',
    nomComplet: 'Admin Scripts',
    role: 'administration' as const,
  },
]

const MOT_DE_PASSE_DEV = 'Password123'

async function main() {
  if (env.NODE_ENV === 'production') {
    throw new Error('Le seed ne doit jamais être exécuté en production.')
  }

  const motDePasse = await hacherMotDePasse(MOT_DE_PASSE_DEV)

  for (const compte of comptes) {
    await prisma.user.upsert({
      where: { email: compte.email },
      update: {},
      create: { ...compte, motDePasse, doitChangerMotDePasse: false },
    })
    console.log(`  ✓ ${compte.role.padEnd(15)} ${compte.email}`)
  }

  // Compte supplémentaire pour tester le parcours « 1re connexion ».
  await prisma.user.upsert({
    where: { email: 'nouveau@pfe.local' },
    update: {},
    create: {
      email: 'nouveau@pfe.local',
      nomComplet: 'Nouveau Compte',
      role: 'etudiant',
      motDePasse,
      doitChangerMotDePasse: true,
    },
  })
  console.log('  ✓ etudiant        nouveau@pfe.local (doit changer son mot de passe)')

  console.log(`\nMot de passe pour tous les comptes : ${MOT_DE_PASSE_DEV}`)
}

main()
  .catch((erreur) => {
    console.error('Seed en échec :', erreur)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
