import { v4 as uuidv4 } from 'uuid'
import { getDb } from '../db.js'

export function createPendingReport(repoId, fromDate, toDate) {
  const id = `rpt_${uuidv4()}`
  getDb().prepare(`
    INSERT INTO reports (id, repo_id, from_date, to_date, status)
    VALUES (?, ?, ?, ?, 'pending')
  `).run(id, repoId, fromDate, toDate)
  return id
}

export function getReport(id) {
  return getDb().prepare(`
    SELECT rp.*, r.title AS repo_title, r.provider AS repo_provider
    FROM reports rp JOIN repos r ON r.id = rp.repo_id
    WHERE rp.id = ?
  `).get(id)
}

export function listReports({ repoId, limit = 20, offset = 0 } = {}) {
  const where = repoId ? 'WHERE rp.repo_id = ?' : ''
  const params = repoId ? [repoId, limit, offset] : [limit, offset]
  return getDb().prepare(`
    SELECT rp.id, rp.repo_id, rp.from_date, rp.to_date, rp.status, rp.error,
           rp.analysis_depth, rp.commit_count, rp.total_commits, rp.truncated,
           rp.next_focus, rp.activity_theme, rp.created_at,
           r.title AS repo_title
    FROM reports rp JOIN repos r ON r.id = rp.repo_id
    ${where}
    ORDER BY rp.created_at DESC
    LIMIT ? OFFSET ?
  `).all(...params)
}

export function finishReport(id, fields) {
  const db = getDb()
  db.prepare(`
    UPDATE reports SET
      status = 'done',
      summary = @summary,
      contributors = @contributors,
      next_focus = @next_focus,
      activity_theme = @activity_theme,
      risk_signals = @risk_signals,
      analysis_depth = @analysis_depth,
      commit_count = @commit_count,
      total_commits = @total_commits,
      truncated = @truncated
    WHERE id = @id
  `).run({ id, ...fields })
}

export function failReport(id, errorMessage, partialSummary = null) {
  getDb().prepare(`
    UPDATE reports SET status='error', error=?, summary=COALESCE(?, summary)
    WHERE id=?
  `).run(errorMessage, partialSummary, id)
}
