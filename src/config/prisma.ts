import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '../generated/prisma/client'
import { env, isDevelopment } from './env'

/**
 * Single shared PrismaClient instance.
 * Prisma 7 connects through a driver adapter (node-postgres) rather than
 * the old Rust query engine.
 *
 * The instance is cached on globalThis in dev so tsx hot-reloads reuse one
 * connection pool instead of opening a new one on every restart.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient }

function createPrismaClient() {
  const adapter = new PrismaPg({ connectionString: env.DATABASE_URL })

  return new PrismaClient({
    adapter,
    log: isDevelopment ? ['warn', 'error'] : ['error'],
  })
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient()

if (isDevelopment) {
  globalForPrisma.prisma = prisma
}
