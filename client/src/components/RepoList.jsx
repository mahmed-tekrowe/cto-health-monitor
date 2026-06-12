import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api.js'

export default function RepoList() {
  const [repos, setRepos] = useState(null)
  const navigate = useNavigate()
  const pollRef = useRef(null)

  async function refresh() {
    try { setRepos(await api.listRepos()) } catch { setRepos([]) }
  }

  useEffect(() => { refresh() }, [])

  // Live-poll while any repo is cloning so the chip resolves in place —
  // a delayed clone failure must be visible where the user is looking.
  useEffect(() => {
    const cloning = repos?.some(r => r.clone_status === 'cloning')
    if (cloning && !pollRef.current) {
      pollRef.current = setInterval(refresh, 2000)
    } else if (!cloning && pollRef.current) {
      clearInterval(pollRef.current)
      pollRef.current = null
    }
    return () => { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null } }
  }, [repos])

  async function remove(repo) {
    const warning = repo.provider === 'local'
      ? `Remove "${repo.title}" from the registry? Your local repository directory is NOT deleted.`
      : `Delete "${repo.title}"? Its server-side clone and all its reports are deleted.`
    if (!window.confirm(warning)) return
    await api.deleteRepo(repo.id)
    refresh()
  }

  function tokenChip(repo) {
    if (!repo.token_expires_at) return null
    const expires = new Date(repo.token_expires_at)
    if (expires < new Date()) return <span className="badge error">token expired</span>
    if (expires < new Date(Date.now() + 14 * 86400_000)) return <span className="badge warn">token expires soon</span>
    return null
  }

  if (repos === null) {
    return <section className="card"><div className="skeleton-row" /><div className="skeleton-row" /></section>
  }

  return (
    <section className="card">
      <div className="list-header">
        <h2>Repositories</h2>
        <Link className="button primary" to="/repos/new">Register repo</Link>
      </div>

      {repos.length === 0 && (
        <div className="empty-state">
          <p>No repos yet. Register one to start generating health reports.</p>
          <Link className="button primary" to="/repos/new">Register your first repo</Link>
        </div>
      )}

      {repos.length > 0 && (
        <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr><th>Title</th><th>Provider</th><th>Status</th><th>Reports</th><th>Last report</th><th>Last fetch</th><th></th></tr>
          </thead>
          <tbody>
            {repos.map(repo => (
              <tr key={repo.id}>
                <td>
                  <strong>{repo.title}</strong>
                  {repo.description && <div className="muted">{repo.description}</div>}
                </td>
                <td data-label="Provider">{repo.provider}</td>
                <td data-label="Status">
                  {repo.clone_status === 'ready' && <span className="badge ok">ready</span>}
                  {repo.clone_status === 'cloning' && <span className="badge pending">cloning…</span>}
                  {repo.clone_status === 'error' && (
                    <>
                      <span className="badge error">
                        clone failed — <button className="link-button" onClick={() => navigate(`/repos/${repo.id}/edit`)}>edit token</button>
                      </span>
                      {/* visible (not tooltip-only): touch devices have no hover */}
                      <div className="muted clone-error-detail">{repo.clone_error?.slice(0, 120)}</div>
                    </>
                  )}
                  {' '}{tokenChip(repo)}
                </td>
                <td data-label="Reports">{repo.report_count}</td>
                <td data-label="Last report" className="muted">{repo.last_report_at ? new Date(repo.last_report_at + 'Z').toLocaleDateString() : '—'}</td>
                <td data-label="Last fetch" className="muted">{repo.last_fetched_at ? new Date(repo.last_fetched_at + 'Z').toLocaleString() : '—'}</td>
                <td className="row-actions">
                  <Link to={`/repos/${repo.id}/edit`}>Edit</Link>
                  <button className="link-button danger" onClick={() => remove(repo)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}

      {repos.some(r => r.clone_status === 'error') && (
        <p className="muted">A failed clone retries automatically when you update its token or URL.</p>
      )}
    </section>
  )
}
