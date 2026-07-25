import rateLimit from 'express-rate-limit'
import { isDevelopment } from '../config/env'

/** Global API rate limiter. Relaxed in development. */
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: isDevelopment ? 1000 : 100,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, error: 'Too many requests, please try again later.' },
})

/** Stricter limiter intended for auth endpoints (login, register, reset). */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: isDevelopment ? 100 : 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, error: 'Too many attempts, please try again later.' },
})
