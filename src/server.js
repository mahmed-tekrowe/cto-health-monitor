import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import path from 'path'
import fs from 'fs'
import { initDb } from './db.js'
import { dataDir, dbPath, PROJECT_ROOT } from './paths.js'
import reposRouter from './routes/repos.js'
import reportsRouter from './routes/reports.js'

const PORT = parseInt(process.env.PORT, 10) || 3001
const VITE_URL = `http://localhost:${process.env.VITE_PORT || 5173}`

// Fail fast with problem + cause + fix. A bad key must not surface for the
// first time as a cryptic SDK error after the user has registered repos.
export function validateEnv() {
  const problems = []
  if (!fs.existsSync(path.join(PROJECT_ROOT, '.env')) && !process.env.APP_SECRET) {
    problems.push('No .env file found. Fix: cp .env.example .env, then fill in the values.')
  }
  if (!process.env.APP_SECRET || process.env.APP_SECRET.trim().length < 32) {
    problems.push('APP_SECRET is missing or shorter than 32 characters (it encrypts repo tokens at rest). Fix: openssl rand -hex 32, paste into .env')
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    problems.push('ANTHROPIC_API_KEY is missing (it powers report generation). Fix: create a key at https://console.anthropic.com/settings/keys and paste into .env')
  }
  return problems
}

export function createApp() {
  const app = express()
  app.use(express.json({ limit: '1mb' }))

  // DNS-rebinding guard: a malicious page can resolve its domain to 127.0.0.1;
  // CORS doesn't stop that, the Host header check does.
  app.use((req, res, next) => {
    const host = (req.headers.host || '').split(':')[0]
    if (host !== 'localhost' && host !== '127.0.0.1' && host !== '[::1]') {
      return res.status(403).json({ error: 'Host not allowed — this tool only serves localhost' })
    }
    next()
  })

  app.use(cors({ origin: /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/ }))

  app.use('/api/repos', reposRouter)
  app.use('/api/reports', reportsRouter)

  const dist = path.join(PROJECT_ROOT, 'dist')
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist))
    app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')))
  } else {
    app.get('/', (req, res) => {
      res.status(200).send(
        `<pre>CTO Health Monitor API is running.\n\n` +
        `In development, open the app at ${VITE_URL}\n` +
        `For production, build the client first: npm run build, then restart.</pre>`
      )
    })
  }

  return app
}

function main() {
  const problems = validateEnv()
  if (problems.length > 0) {
    console.error('Cannot start:\n' + problems.map(p => `  ✗ ${p}`).join('\n'))
    process.exit(1)
  }

  initDb()
  console.log(`[paths] data: ${dataDir()}  db: ${dbPath()}`)

  const app = createApp()
  const server = app.listen(PORT, '127.0.0.1', () => {
    console.log(`[api] listening on http://127.0.0.1:${PORT}`)
    if (process.env.NODE_ENV !== 'production') {
      console.log(`[app] open ${VITE_URL} in your browser`)
    }
  })

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use. Fix: stop the other process, or set PORT in .env`)
      process.exit(1)
    }
    throw err
  })
}

// Only boot when run directly (tests import createApp without listening)
if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  main()
}
