import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import multer from 'multer'
import { AppError } from '../utils/app-error'
import { env } from './env'

/** Dossier de dépôt des documents. Racine du backend, pas du process courant. */
export const dossierDocuments = path.resolve(__dirname, '../../', env.DOSSIER_UPLOADS, 'documents')
fs.mkdirSync(dossierDocuments, { recursive: true })

/**
 * Extensions acceptées, tous types confondus — la correspondance stricte avec
 * le `type` du document (rapport/code/presentation) est vérifiée dans
 * `documentService`, qui a accès au corps de la requête déjà validé. Le
 * champ `type` du formulaire n'est pas fiable ici : selon l'ordre des champs
 * dans le multipart, `req.body` peut ne pas encore être peuplé à ce stade.
 */
const EXTENSIONS_ACCEPTEES = ['.pdf', '.doc', '.docx', '.ppt', '.pptx', '.zip']

const stockage = multer.diskStorage({
  destination: dossierDocuments,
  filename: (_req, file, cb) => {
    cb(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`)
  },
})

/**
 * Upload d'un classeur Excel pour l'import de comptes (`POST /api/import/*`).
 * En mémoire : le fichier est parsé puis jeté, rien n'a besoin d'être conservé
 * sur disque — seul le rapport d'import est persisté.
 */
export const uploadExcel = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (path.extname(file.originalname).toLowerCase() !== '.xlsx') {
      return cb(AppError.badRequest('Le fichier doit être un classeur Excel (.xlsx).'))
    }
    cb(null, true)
  },
}).single('fichier')

/** Middleware d'upload pour `POST /api/documents` — champ multipart `fichier`, optionnel. */
export const uploadDocument = multer({
  storage: stockage,
  limits: { fileSize: env.TAILLE_MAX_DOCUMENT_MO * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase()
    if (!EXTENSIONS_ACCEPTEES.includes(extension)) {
      return cb(AppError.badRequest(`Format de fichier non accepté (${EXTENSIONS_ACCEPTEES.join(', ')}).`))
    }
    cb(null, true)
  },
}).single('fichier')
