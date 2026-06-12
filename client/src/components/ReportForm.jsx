import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api.js'

// Presets compute boundaries in the BROWSER's timezone and send explicit ISO
// instants — a UTC "Today" would drop the previous evening's commits for
// anyone east of Greenwich and quietly erode trust in the report.
function presetRange(preset) {
  const now = new Date()
  const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x }
  if (preset === 'today') return [startOfDay(now), now]
  if (preset === 'week') {
    const start = startOfDay(now)
    start.setDate(start.getDate() - start.getDay() + 1) // Monday
    return [start, now]
  }
  const start = startOfDay(now)
  start.setDate(1)
  return [start, now]
}

function toLocalInputValue(d) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export default function ReportForm() {
  const [repos, setRepos] = useState(null)
  const [repoId, setRepoId] = useState('')
  const [preset, setPreset] = useState('week') // default This Week — "Today" 422s on quiet repos
  const [from, setFrom] = useState(() => toLocalInputValue(presetRange('week')[0]))
  const [to, setTo] = useState(() => toLocalInputValue(new Date()))
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)
  const navigate = useNavigate()

  useEffect(() => {
    api.listRepos().then(setRepos).catch(() => setRepos([]))
  }, [])

  useEffect(() => {
    if (preset === 'custom') return
    const [start, end] = presetRange(preset)
    setFrom(toLocalInputValue(start))
    setTo(toLocalInputValue(end))
  }, [preset])

  const selectedRepo = repos?.find(r => r.id === repoId)
  const tokenExpiring = selectedRepo?.token_expires_at &&
    new Date(selectedRepo.token_expires_at) < new Date(Date.now() + 14 * 86400_000)

  // local date string → explicit instant at local midnight / end-of-day
  const fromInstant = new Date(`${from}T00:00:00`).toISOString()
  const toInstant = new Date(`${to}T23:59:59`).toISOString()
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone

  async function submit(e) {
    e.preventDefault()
    if (submitting) return
    setSubmitting(true)
    setError(null)
    try {
      const { id } = await api.generateReport({ repo_id: repoId, from: fromInstant, to: toInstant })
      navigate(`/reports/${id}`) // immediate navigation = inherent double-submit guard
    } catch (err) {
      setError(err.message)
      setSubmitting(false)
    }
  }

  if (repos === null) return <section className="card"><div className="skeleton-row" /><div className="skeleton-row" /></section>

  if (repos.length === 0) {
    return (
      <section className="card empty-state">
        <h2>Generate a report</h2>
        <p>Register a repo first — reports are generated from your registered repositories.</p>
        <Link className="button primary" to="/repos/new">Register your first repo</Link>
      </section>
    )
  }

  return (
    <section className="card">
      <h2>Generate a report</h2>
      <p className="card-sub">Pick a repo and a window — the AI reads the commits and tells you what matters.</p>
      <form onSubmit={submit} className="report-form">
        <label>
          Repository
          <select value={repoId} onChange={e => setRepoId(e.target.value)} required>
            <option value="" disabled>Select a repo…</option>
            {repos.map(r => (
              <option key={r.id} value={r.id} disabled={r.clone_status !== 'ready'}>
                {r.title}{r.clone_status === 'cloning' ? ' (cloning…)' : r.clone_status === 'error' ? ' (clone failed)' : ''}
              </option>
            ))}
          </select>
        </label>
        {tokenExpiring && (
          <p className="warning-inline">
            ⚠ This repo's access token {new Date(selectedRepo.token_expires_at) < new Date() ? 'has expired' : 'expires soon'} — <Link to={`/repos/${repoId}/edit`}>update it</Link> to avoid fetch failures.
          </p>
        )}
        <div className="preset-row" role="group" aria-label="Timeframe">
          {[['today', 'Today'], ['week', 'This Week'], ['month', 'This Month']].map(([key, label]) => (
            <button type="button" key={key}
              className={`chip ${preset === key ? 'chip-active' : ''}`}
              onClick={() => setPreset(key)}>{label}</button>
          ))}
        </div>
        <div className="date-row">
          <label>From <input type="date" value={from} required
            onChange={e => { setFrom(e.target.value); setPreset('custom') }} /></label>
          <label>To <input type="date" value={to} required
            onChange={e => { setTo(e.target.value); setPreset('custom') }} /></label>
        </div>
        <p className="muted">Resolved range: {new Date(fromInstant).toLocaleString()} – {new Date(toInstant).toLocaleString()} ({tz})</p>
        {error && <p className="error-inline">{error}</p>}
        <button className="button primary" type="submit" disabled={!repoId || submitting}>
          {submitting ? 'Generating…' : 'Generate report'}
        </button>
      </form>
    </section>
  )
}
