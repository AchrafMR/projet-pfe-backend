import express from 'express'
import cookieParser from 'cookie-parser'
import cors from 'cors'
import helmet from 'helmet'
import morgan from 'morgan'
import routes from './routes'
import { apiLimiter } from './middlewares/rate-limiter'
import { errorHandler, notFoundHandler } from './middlewares/error-handler'
import { env, isDevelopment } from './config/env'

const app = express()

// Sécurité & parsing
app.use(helmet())
app.use(
  cors({
    origin: env.CORS_ORIGIN,
    // Requis pour que le cookie httpOnly du refresh token circule.
    credentials: true,
  }),
)
app.use(express.json({ limit: '10mb' }))
app.use(express.urlencoded({ extended: true }))
app.use(cookieParser())

// Journalisation des requêtes
app.use(morgan(isDevelopment ? 'dev' : 'combined'))

// Limitation de débit globale
app.use('/api', apiLimiter)

// Routes
app.use('/api', routes)

// 404 + gestion d'erreurs centralisée — doivent rester en dernier
app.use(notFoundHandler)
app.use(errorHandler)

export default app
