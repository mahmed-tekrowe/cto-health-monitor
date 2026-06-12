import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api.js'

const PAGE = 20

export default function ReportList() {
  const [reports, setReports] = useState(null)
  const [repos, setRepos] = useState([])
  const [filter, setFilter] = useState('')
  const [offset, setOffset] = useState(0)
  const [exhausted, setExhausted] = useState(false)

  useEffect(() => { api.listRepos().then(setRepos).catch(() => {}) }, [])

  useEffect(() => {
    setReports(null); setOffset(0); setExhausted(false)
    api.listReports({ repo_id: filter, limit: PAGE, offset: 0 })
      .then(rows => { setReports(rows); setExhausted(rows.length < PAGE) })
      .catch(() => setReports([]))
  }, [filter])

  async function loadMore() {
    const next = offset + PAGE
    const rows = await api.listReports({ repo_id: filter, limit: PAGE, offset: next })
    setReports(prev => [...prev, ...rows])
    setOffset(next)
    if (rows.length < PAGE) setExhausted(true)
  }

  return (
    <section className="card">
      <div className="list-header">
        <h2>Reports</h2>
        <select value={filter} onChange={e => setFilter(e.target.value)} aria-label="Filter by repo">
          <option value="">All repos</option>
          {repos.map(r => <option key={r.id} value={r.id}>{r.title}</option>)}
        </select>
      </div>

      {reports === null && <><div className="skeleton-row" /><div className="skeleton-row" /><div className="skeleton-row" /></>}

      {reports?.length === 0 && (
        <p className="empty-state">Reports you generate will appear here.</p>
      )}

      {reports?.length > 0 && (
        <table className="data-table">
          <thead>
            <tr><th>Repo</th><th>Range</th><th>Status</th><th>Theme</th><th>Generated</th></tr>
          </thead>
          <tbody>
            {reports.map(r => (
              <tr key={r.id}>
                <td><Link to={`/reports/${r.id}`}>{r.repo_title}</Link></td>
                <td className="muted">{r.from_date?.slice(0, 10)} → {r.to_date?.slice(0, 10)}</td>
                <td>
                  {r.status === 'done' && <span className="badge ok">done{r.truncated ? ' (partial)' : ''}</span>}
                  {r.status === 'pending' && <span className="badge pending">generating…</span>}
                  {r.status === 'error' && (
                    <span className="badge error" title={r.error}>failed — {r.error?.slice(0, 60)}</span>
                  )}
                </td>
                <td>{r.activity_theme || '—'}</td>
                <td className="muted">{new Date(r.created_at + 'Z').toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {reports?.length > 0 && !exhausted && (
        <button className="button" onClick={loadMore}>Load more</button>
      )}
    </section>
  )
}
