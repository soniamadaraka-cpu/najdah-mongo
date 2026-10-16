import express from 'express'
import helmet from 'helmet'
import cors from 'cors'
// The Express app. src/index.js runs it on this computer or a server; on Vercel, api/index.js uses it.
import { config } from './config.js'
import { connectDb } from './db.js'
import { HttpError } from './validate.js'
import publicRoutes from './routes/public.js'
import donationRoutes from './routes/donations.js'
import adminRoutes from './routes/admin.js'

const app = express()
app.set('trust proxy', 1) // real visitor IPs behind the host's proxy (for rate limits)
app.use(helmet())

// Only the Najdah website may call this API from a browser (credentials = admin login cookie).
app.use(
  '/api',
  cors({
    origin: (origin, done) => done(null, !origin || config.corsOrigins.includes(origin)),
    credentials: true,
  }),
)

// Stripe's webhook needs the raw body, so JSON parsing skips that one route.
const json = express.json({ limit: '50kb' })
app.use((req, res, next) => (req.path === '/api/donations/stripe/webhook' ? next() : json(req, res, next)))

app.get('/api/health', (_req, res) => res.json({ ok: true }))

// Every other API request needs the database
app.use('/api', async (_req, _res, next) => {
  try {
    await connectDb()
    next()
  } catch (err) {
    console.error('[db]', err.message)
    next(new HttpError(503, 'The service is temporarily unavailable, please try again shortly'))
  }
})

app.use('/api', publicRoutes)
app.use('/api/donations', donationRoutes)
app.use('/api/admin', adminRoutes)
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }))

// One place that turns thrown errors into JSON the website can show.
app.use((err, _req, res, _next) => {
  // HttpErrors carry a message meant for the visitor; anything else is an unexpected bug.
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid request' })
  console.error(err)
  res.status(err.status || 500).json({ error: 'Something went wrong, please try again' })
})

export default app
