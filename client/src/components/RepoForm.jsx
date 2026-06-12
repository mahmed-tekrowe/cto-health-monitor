import { useEffect, useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { api } from '../api.js'

const TOKEN_HELP = {
  github: 'Fine-grained PAT with Contents: Read (or classic PAT with repo scope). github.com → Settings → Developer settings.',
  gitlab: 'Project access token or PAT with read_repository scope.',
  bitbucket: 'Repository Access Token. Note: App Passwords will NOT work here (they need a username).',
  local: null,
}

export default function RepoForm() {
  const { id } = useParams()
  const editing = Boolean(id)
  const navigate = useNavigate()

  const [form, setForm] = useState({
    title: '', description: '', provider: 'github',
    remote_url: '', local_path: '', default_branch: 'main',
    access_token: '', token_expires_at: '',
  })
  const [hasToken, setHasToken] = useState(false)
  // Token contract: 'keep' omits access_token from the PUT entirely; an
  // untouched edit save must never wipe the stored credential.
  const [tokenAction, setTokenAction] = useState('keep') // keep|replace|remove
  const [error, setError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [loaded, setLoaded] = useState(!editing)

  useEffect(() => {
    if (!editing) return
    api.getRepo(id).then(repo => {
      setForm(f => ({
        ...f,
        title: repo.title || '',
        description: repo.description || '',
        provider: repo.provider,
        remote_url: repo.remote_url || '',
        local_path: repo.provider === 'local' ? repo.local_path : '',
        default_branch: repo.default_branch || 'main',
        token_expires_at: repo.token_expires_at ? repo.token_expires_at.slice(0, 10) : '',
      }))
      setHasToken(repo.has_token)
      setLoaded(true)
    }).catch(err => { setError(err.message); setLoaded(true) })
  }, [editing, id])

  const isLocal = form.provider === 'local'

  function set(key, value) {
    setForm(f => ({ ...f, [key]: value }))
  }

  async function submit(e) {
    e.preventDefault()
    if (submitting) return
    setSubmitting(true)
    setError(null)
    try {
      if (editing) {
        const payload = {
          title: form.title,
          description: form.description,
          default_branch: form.default_branch,
          token_expires_at: form.token_expires_at || '',
        }
        if (!isLocal && form.remote_url) payload.remote_url = form.remote_url
        if (tokenAction === 'replace') payload.access_token = form.access_token
        if (tokenAction === 'remove') payload.access_token = ''
        await api.updateRepo(id, payload)
      } else {
        const payload = {
          title: form.title,
          description: form.description,
          provider: form.provider,
          default_branch: form.default_branch,
        }
        if (isLocal) payload.local_path = form.local_path
        else {
          payload.remote_url = form.remote_url
          if (form.access_token) payload.access_token = form.access_token
          if (form.token_expires_at) payload.token_expires_at = form.token_expires_at
        }
        await api.createRepo(payload)
      }
      navigate('/repos')
    } catch (err) {
      setError(err.message)
      setSubmitting(false)
    }
  }

  if (!loaded) return <section className="card"><div className="skeleton-row" /></section>

  return (
    <section className="card narrow">
      <h2>{editing ? 'Edit repo' : 'Register repo'}</h2>
      <form onSubmit={submit} className="repo-form">
        <label>Title
          <input value={form.title} onChange={e => set('title', e.target.value)} required maxLength={120} />
        </label>
        <label>Description
          <input value={form.description} onChange={e => set('description', e.target.value)} maxLength={300} />
        </label>

        {!editing && (
          <label>Provider
            <select value={form.provider} onChange={e => set('provider', e.target.value)}>
              <option value="github">GitHub</option>
              <option value="gitlab">GitLab</option>
              <option value="bitbucket">Bitbucket</option>
              <option value="local">Local path (no token needed)</option>
            </select>
          </label>
        )}

        {isLocal ? (
          !editing && (
            <label>Local path
              <input value={form.local_path} onChange={e => set('local_path', e.target.value)}
                placeholder="/Users/you/projects/my-repo" required />
            </label>
          )
        ) : (
          <label>Remote URL (https)
            <input type="url" value={form.remote_url} onChange={e => set('remote_url', e.target.value)}
              placeholder="https://github.com/org/repo.git" required />
          </label>
        )}

        <label>Default branch
          <input value={form.default_branch} onChange={e => set('default_branch', e.target.value)} required />
        </label>

        {!isLocal && (
          <fieldset className="token-fieldset">
            <legend>Access token {isLocal ? '' : '(needed for private repos)'}</legend>
            {editing && hasToken && tokenAction === 'keep' && (
              <div className="token-configured">
                <span className="badge ok">Token configured ✓</span>
                <button type="button" className="link-button" onClick={() => setTokenAction('replace')}>Replace token</button>
                <button type="button" className="link-button danger" onClick={() => setTokenAction('remove')}>Remove token</button>
              </div>
            )}
            {editing && tokenAction === 'remove' && (
              <p className="warning-inline">Token will be removed on save (repo becomes public-access). <button type="button" className="link-button" onClick={() => setTokenAction('keep')}>Undo</button></p>
            )}
            {(!editing || !hasToken || tokenAction === 'replace') && (
              <>
                <label>{editing && tokenAction === 'replace' ? 'New token' : 'Token'}
                  <input type="password" value={form.access_token}
                    onChange={e => { set('access_token', e.target.value); if (editing && hasToken) setTokenAction('replace') }}
                    placeholder="leave empty for public repos" autoComplete="off" />
                </label>
                {editing && tokenAction === 'replace' && hasToken && (
                  <button type="button" className="link-button" onClick={() => { setTokenAction('keep'); set('access_token', '') }}>Cancel — keep existing token</button>
                )}
              </>
            )}
            {TOKEN_HELP[form.provider] && <p className="muted">{TOKEN_HELP[form.provider]}</p>}
            <label>Token expiry date (optional — enables expiry warnings)
              <input type="date" value={form.token_expires_at} onChange={e => set('token_expires_at', e.target.value)} />
            </label>
          </fieldset>
        )}

        {error && <p className="error-inline">{error}</p>}
        <div className="form-actions">
          <button className="button primary" type="submit" disabled={submitting}>
            {submitting ? 'Saving…' : editing ? 'Save changes' : 'Register'}
          </button>
          <Link className="button" to="/repos">Cancel</Link>
        </div>
      </form>
    </section>
  )
}
