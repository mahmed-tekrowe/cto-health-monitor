import { v4 as uuidv4 } from 'uuid'
import path from 'path'
import fs from 'fs'
import os from 'os'
import { getDb } from '../db.js'
import { encrypt } from './cryptoService.js'
import { redactSecrets } from '../lib/redactSecrets.js'
import { withRepoLock } from '../lib/repoMutex.js'
import { reposDir, resolveFromRoot } from '../paths.js'
import { validateRemoteUrl, cloneRepo, isGitRepo } from './gitService.js'

export class ValidationError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.name = 'ValidationError'
    this.status = status
  }
}

function toPublic(row) {
  if (!row) return null
  const { access_token, ...rest } = row
  return {
    ...rest,
    has_token: Boolean(access_token),
    report_count: row.report_count ?? 0,
  }
}

const LIST_SQL = `
  SELECT r.*,
         (SELECT COUNT(*) FROM reports rp WHERE rp.repo_id = r.id) AS report_count,
         (SELECT MAX(rp.created_at) FROM reports rp WHERE rp.repo_id = r.id) AS last_report_at
  FROM repos r
`

export function listRepos() {
  return getDb().prepare(`${LIST_SQL} ORDER BY r.created_at DESC`).all().map(toPublic)
}

export function getRepo(id) {
  return toPublic(getDb().prepare(`${LIST_SQL} WHERE r.id = ?`).get(id))
}

export function getRepoWithToken(id) {
  return getDb().prepare(`SELECT * FROM repos WHERE id = ?`).get(id)
}

// realpath containment — naive startsWith fails on /base-evil siblings and on
// symlinks pointing outside the allowed base.
function validateLocalPath(localPath) {
  if (!localPath) throw new ValidationError('local_path is required for provider=local')
  const resolved = resolveFromRoot(localPath)
  if (!fs.existsSync(resolved)) throw new ValidationError(`local_path does not exist: ${resolved}`)
  const real = fs.realpathSync(resolved)
  const allowedBase = fs.realpathSync(process.env.ALLOWED_BASE_PATH || os.homedir())
  const rel = path.relative(allowedBase, real)
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new ValidationError(
      `local_path must be inside ${allowedBase}. To allow other locations, set ALLOWED_BASE_PATH in .env and restart.`
    )
  }
  return real
}

export async function createRepo(input) {
  const db = getDb()
  const { title, description, provider, remote_url, default_branch, access_token, local_path, token_expires_at } = input

  if (!title?.trim()) throw new ValidationError('title is required')
  if (!provider) throw new ValidationError('provider is required')
  if (!['github', 'gitlab', 'bitbucket', 'local'].includes(provider)) {
    throw new ValidationError(`provider must be github, gitlab, bitbucket, or local`)
  }

  const id = `repo_${uuidv4()}`
  let resolvedPath
  let cloneStatus = 'ready'

  if (provider === 'local') {
    resolvedPath = validateLocalPath(local_path)
    if (!(await isGitRepo(resolvedPath))) {
      throw new ValidationError(`local_path is not a git repository: ${resolvedPath}`)
    }
  } else {
    if (!remote_url) throw new ValidationError('remote_url is required for remote providers')
    const check = validateRemoteUrl(remote_url, provider)
    if (!check.ok) throw new ValidationError(check.reason)
    const dupe = db.prepare(`SELECT id FROM repos WHERE remote_url = ?`).get(remote_url)
    if (dupe) throw new ValidationError('This remote_url is already registered', 409)
    resolvedPath = path.join(reposDir(), id)
    cloneStatus = 'cloning'
  }

  db.prepare(`
    INSERT INTO repos (id, title, description, provider, remote_url, local_path,
                       default_branch, access_token, token_expires_at, clone_status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, title.trim(), description || null, provider,
    provider === 'local' ? null : remote_url, resolvedPath,
    default_branch || 'main', access_token ? encrypt(access_token) : null,
    token_expires_at || null, cloneStatus
  )

  if (cloneStatus === 'cloning') startClone(id)
  return getRepo(id)
}

function setCloneState(id, status, error = null) {
  getDb().prepare(`UPDATE repos SET clone_status=?, clone_error=?, updated_at=datetime('now') WHERE id=?`)
    .run(status, error, id)
}

// Async clone behind the per-repo mutex (DELETE during clone must serialize).
// Failure is observed on the repo row — POST already returned 201.
function startClone(id) {
  withRepoLock(id, async () => {
    const repo = getRepoWithToken(id)
    if (!repo || repo.clone_status !== 'cloning') return
    try {
      const { decrypt } = await import('./cryptoService.js')
      const token = repo.access_token ? decrypt(repo.access_token) : null
      await cloneRepo(repo.remote_url, repo.provider, token, repo.local_path)
      setCloneState(id, 'ready')
      console.log(`[clone] ${repo.title} ready`)
    } catch (err) {
      const reason = redactSecrets(err).split('\n').slice(0, 3).join(' ').trim()
      setCloneState(id, 'error', `Clone failed: ${reason} — check the token scopes and URL, then edit the repo to retry.`)
      console.warn(`[clone] ${repo.title} failed: ${redactSecrets(err).split('\n')[0]}`)
    }
  }).catch(() => {})
}

export async function updateRepo(id, input) {
  const db = getDb()
  const existing = getRepoWithToken(id)
  if (!existing) return null

  const fields = []
  const values = []
  let tokenChanged = false

  for (const key of ['title', 'description', 'default_branch', 'token_expires_at']) {
    if (input[key] !== undefined) {
      fields.push(`${key} = ?`)
      values.push(input[key] === '' ? null : input[key])
    }
  }
  if (input.remote_url !== undefined && existing.provider !== 'local') {
    const check = validateRemoteUrl(input.remote_url, existing.provider)
    if (!check.ok) throw new ValidationError(check.reason)
    fields.push('remote_url = ?')
    values.push(input.remote_url)
    tokenChanged = true
  }
  // Token contract: field OMITTED = keep, '' = clear, value = replace.
  // (The edit form can never show the stored token, so an untouched save
  // must not wipe the credential.)
  if (input.access_token !== undefined) {
    fields.push('access_token = ?')
    values.push(input.access_token === '' ? null : encrypt(input.access_token))
    tokenChanged = true
  }

  if (fields.length > 0) {
    fields.push(`updated_at = datetime('now')`)
    db.prepare(`UPDATE repos SET ${fields.join(', ')} WHERE id = ?`).run(...values, id)
  }

  // A clone-failed repo whose token or URL just changed gets an automatic
  // retry — otherwise it is dead with no recovery short of delete+recreate.
  const updated = getRepoWithToken(id)
  if (tokenChanged && updated.clone_status === 'error' && updated.provider !== 'local') {
    setCloneState(id, 'cloning')
    startClone(id)
  }
  return getRepo(id)
}

export async function deleteRepo(id) {
  const repo = getRepoWithToken(id)
  if (!repo) return false

  await withRepoLock(id, async () => {
    // Never delete a user-supplied directory: only server-managed clones
    // (provider != local AND realpath strictly inside DATA_DIR/repos) are removed.
    if (repo.provider !== 'local') {
      try {
        const base = fs.realpathSync(reposDir())
        const target = fs.existsSync(repo.local_path) ? fs.realpathSync(repo.local_path) : null
        if (target) {
          const rel = path.relative(base, target)
          if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
            fs.rmSync(target, { recursive: true, force: true })
          }
        }
      } catch (err) {
        console.warn(`[delete] could not remove clone dir: ${redactSecrets(err).split('\n')[0]}`)
      }
    }
    getDb().prepare(`DELETE FROM repos WHERE id = ?`).run(id)
  })
  return true
}
