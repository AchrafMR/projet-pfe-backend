import type { Request, Response } from 'express'
import { healthService } from '../services/health.service'
import { sendSuccess } from '../utils/api-response'

/**
 * Controllers only handle req/res and input validation.
 * All business logic is delegated to the service layer.
 */
export const healthController = {
  async getHealth(_req: Request, res: Response) {
    const status = await healthService.getStatus()
    return sendSuccess(res, status)
  },
}
