import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api.js'
import { Card, Badge, StatusDot, EmptyState, SkeletonRows } from './ui.jsx'

const PAGE = 20

const STATUS_KIND = { done: 'ok', pending: 'pending', error: 'error' }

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

  function rowSub(r) {
    const range = `${r.from_date?.slice(0, 10)} → ${r.to_date?.slice(0, 10)}`
    if (r.status === 'error') return `${range} · ${r.error?.slice(0, 70) || 'failed'}`
    if (r.activity_theme) return `${range} · ${r.activity_theme}${r.truncated ? ' · partial' : ''}`
    return range
  }

  return (
    <Card>
      <div className="list-header">
        <h2>Recent reports</h2>
        <select value={filter} onChange={e => setFilter(e.target.value)} aria-label="Filter by repo">
          <option value="">All repos</option>
          {repos.map(r => <option key={r.id} value={r.id}>{r.title}</option>)}
        </select>
      </div>

      {reports === null && <SkeletonRows count={3} />}

      {reports?.length === 0 && (
        <EmptyState><p>Reports you generate will appear here.</p></EmptyState>
      )}

      {reports?.length > 0 && (
        <ul className="row-list">
          {reports.map(r => (
            <li className="row-item" key={r.id}>
              <StatusDot kind={STATUS_KIND[r.status] || 'pending'} />
              <div className="row-main">
                <div className="row-title"><Link to={`/reports/${r.id}`}>{r.repo_title}</Link></div>
                <div className="row-sub" title={r.status === 'error' ? r.error : undefined}>{rowSub(r)}</div>
              </div>
              <Badge kind={STATUS_KIND[r.status] || 'pending'}>
                {r.status === 'pending' ? 'generating…' : r.status === 'error' ? 'failed' : `done${r.truncated ? ' (partial)' : ''}`}
              </Badge>
            </li>
          ))}
        </ul>
      )}

      {reports?.length > 0 && !exhausted && (
        <button className="button" onClick={loadMore} style={{ marginTop: 16 }}>Load more</button>
      )}
    </Card>
  )
}
