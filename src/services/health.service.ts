import { prisma } from '../config/prisma'

export interface HealthStatus {
  status: 'ok'
  database: 'up' | 'down'
  uptime: number
  timestamp: string
}

/**
 * Business logic for the healthcheck. Pings the DB so the endpoint
 * reflects real connectivity rather than just "the process is alive".
 */
export const healthService = {
  async getStatus(): Promise<HealthStatus> {
    let database: HealthStatus['database'] = 'down'

    try {
      await prisma.$queryRaw`SELECT 1`
      database = 'up'
    } catch {
      database = 'down'
    }

    return {
      status: 'ok',
      database,
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    }
  },
}
