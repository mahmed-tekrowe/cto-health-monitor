import { Router } from 'express'
import { getRepo } from '../services/repoService.js'
import { createPendingReport, getReport, listReports } from '../services/reportService.js'
import { runAnalysis } from '../services/analysisService.js'
import * as registry from '../services/streamRegistry.js'

const router = Router()

function isValidInstant(value) {
  if (typeof value !== 'string' || value.length < 10) return false
  const time = Date.parse(value)
  return Number.isFinite(time)
}

// Always-async generation: validate existence + readiness only, insert
// pending, open the stream registry entry, 202. Fetch/log/no-commits errors
// surface via SSE + report status — never as a sync 4xx here.
router.post('/generate', (req, res) => {
  const { repo_id, from, to } = req.body || {}
  const repo = repo_id ? getRepo(repo_id) : null
  if (!repo) return res.status(404).json({ error: 'Repo not found' })
  if (repo.clone_status === 'cloning') {
    return res.status(422).json({ error: 'Repo is still cloning — wait for it to finish' })
  }
  if (repo.clone_status === 'error') {
    return res.status(422).json({ error: 'Repo clone failed — edit the repo (fix token/URL) to retry the clone first' })
  }
  if (!isValidInstant(from) || !isValidInstant(to)) {
    return res.status(400).json({ error: 'from and to must be valid ISO-8601 instants' })
  }
  if (Date.parse(from) > Date.parse(to)) {
    return res.status(400).json({ error: 'from must be before to' })
  }

  const reportId = createPendingReport(repo_id, from, to)
  // Registry entry exists BEFORE the 202 so an immediate stream attach can
  // never race the pipeline start.
  registry.openStream(reportId)
  setImmediate(() => runAnalysis(reportId, repo_id, from, to))
  res.status(202).json({ id: reportId })
})

router.get('/stream/:id', (req, res) => {
  const report = getReport(req.params.id)
  if (!report) return res.status(404).json({ error: 'Report not found' })

  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  })
  res.flushHeaders()

  if (registry.attach(req.params.id, res)) return

  // No in-flight entry: the report reached a terminal state (or predates a
  // restart). Emit the terminal event immediately — the client must never hang.
  if (report.status === 'done') {
    registry._sse(res, 'snapshot', { progress: [], text: report.summary || '' })
    registry._sse(res, 'done', {
      id: report.id,
      analysis_depth: report.analysis_depth,
      truncated: Boolean(report.truncated),
      partial: false,
    })
  } else {
    // Replay any partial prose that was persisted before the failure.
    registry._sse(res, 'snapshot', { progress: [], text: report.summary || '' })
    registry._sse(res, 'error', { message: report.error || 'Generation was interrupted' })
  }
  res.end()
})

router.get('/', (req, res) => {
  const limit = Math.min(parseInt(req.query.limit, 10) || 20, 100)
  const offset = parseInt(req.query.offset, 10) || 0
  res.json(listReports({ repoId: req.query.repo_id, limit, offset }))
})

router.get('/:id', (req, res) => {
  const report = getReport(req.params.id)
  if (!report) return res.status(404).json({ error: 'Report not found' })
  res.json(report)
})

export default router
