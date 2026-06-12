import simpleGit from 'simple-git'
import path from 'path'
import fs from 'fs'
import os from 'os'
import crypto from 'crypto'
import { dataDir } from '../paths.js'

const MAX_COMMITS = 100
const MAX_DIFF_CHARS = 50_000
const FIELD_SEP = '\x1f' // commit subjects legally contain '|' — never split on it
const COMMIT_SEP = '\x02'

export const PROVIDER_HOSTS = {
  github: 'github.com',
  gitlab: 'gitlab.com',
  bitbucket: 'bitbucket.org',
}

// Reject anything that isn't plain https to the pinned provider host.
// git transports include ext:: (arbitrary command execution) and file://
// (local exfiltration); the token must also never travel to an arbitrary host.
export function validateRemoteUrl(remoteUrl, provider) {
  let url
  try {
    url = new URL(remoteUrl)
  } catch {
    return { ok: false, reason: 'remote_url is not a valid URL' }
  }
  if (url.protocol !== 'https:') {
    return { ok: false, reason: `remote_url must use https (got ${url.protocol.replace(':', '')})` }
  }
  const expected = PROVIDER_HOSTS[provider]
  if (!expected) return { ok: false, reason: `unknown provider '${provider}'` }
  if (url.hostname !== expected) {
    return { ok: false, reason: `remote_url host must be ${expected} for provider '${provider}' (got ${url.hostname})` }
  }
  if (url.username || url.password) {
    return { ok: false, reason: 'remote_url must not embed credentials — supply the token in the token field' }
  }
  return { ok: true }
}

// Credentials are injected per-invocation via GIT_ASKPASS + an env var.
// Nothing token-bearing is ever written to .git/config or visible in `ps`
// argv (a URL token or http.extraHeader value would be).
let askpassPath = null
function getAskpassHelper() {
  if (askpassPath && fs.existsSync(askpassPath)) return askpassPath
  const dir = dataDir()
  fs.mkdirSync(dir, { recursive: true })
  askpassPath = path.join(dir, '.git-askpass.sh')
  fs.writeFileSync(askpassPath, '#!/bin/sh\ncase "$1" in\n  Username*) echo "$GIT_AUTH_USER" ;;\n  *) echo "$GIT_AUTH_PASS" ;;\nesac\n', { mode: 0o700 })
  return askpassPath
}

function authUser(provider) {
  return provider === 'bitbucket' ? 'x-token-auth' : 'oauth2'
}

function gitFor(localPath, { provider, token } = {}) {
  // Minimal explicit env: git gets only what it needs, not the whole shell
  // environment (which can carry GIT_EDITOR/GIT_SSH and other repo-affecting
  // variables we never audited).
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    TZ: 'UTC',
    GIT_TERMINAL_PROMPT: '0',
  }
  if (token) {
    env.GIT_ASKPASS = getAskpassHelper()
    env.GIT_AUTH_USER = authUser(provider)
    env.GIT_AUTH_PASS = token
  }
  const git = simpleGit({
    ...(localPath ? { baseDir: localPath } : {}),
    // These overrides DISABLE repo-controlled execution vectors (empty
    // credential helper, no fsmonitor, /dev/null hooks) and our ASKPASS env
    // injects credentials. simple-git can't tell "disable" from "hijack", so
    // each category needs an explicit opt-in. All values here are constants —
    // never user input.
    config: ['credential.helper=', 'core.fsmonitor=', 'core.hooksPath=/dev/null'],
    unsafe: {
      allowUnsafeCredentialHelper: true,
      allowUnsafeFsMonitor: true,
      allowUnsafeHooksPath: true,
      allowUnsafeAskPass: true,
    },
  })
  return git.env(env)
}

// Clone into a temp dir, then rename — a crash mid-clone must not leave a
// partial directory that bricks every retry.
export async function cloneRepo(remoteUrl, provider, token, localPath) {
  const parent = path.dirname(localPath)
  fs.mkdirSync(parent, { recursive: true })
  const tmp = path.join(parent, `.tmp-clone-${crypto.randomBytes(6).toString('hex')}`)
  try {
    await gitFor(null, { provider, token }).clone(remoteUrl, tmp, ['--single-branch'])
    if (fs.existsSync(localPath)) fs.rmSync(localPath, { recursive: true, force: true })
    fs.renameSync(tmp, localPath)
  } finally {
    if (fs.existsSync(tmp)) fs.rmSync(tmp, { recursive: true, force: true })
  }
}

export async function fetchRepo(localPath, remoteUrl, provider, token) {
  await gitFor(localPath, { provider, token }).fetch('origin')
}

function refFor(localPath, branch) {
  // Server-managed clones track origin/<branch>; local repos may have no remote.
  const headsPath = path.join(localPath, '.git', 'refs', 'remotes', 'origin')
  const packed = path.join(localPath, '.git', 'packed-refs')
  const hasOrigin = fs.existsSync(headsPath) ||
    (fs.existsSync(packed) && fs.readFileSync(packed, 'utf8').includes('refs/remotes/origin/'))
  return hasOrigin ? `origin/${branch}` : branch
}

// One traversal yields commit metadata AND per-commit numstat, so the
// contributor table is computed from the SAME truncated set the AI analyzes.
export async function getCommitsWithStats(localPath, branch, fromInstant, toInstant) {
  const git = gitFor(localPath)
  const ref = refFor(localPath, branch)
  const raw = await git.raw([
    'log', ref,
    '--no-merges',
    `--since=${fromInstant}`,
    `--until=${toInstant}`,
    `--format=${COMMIT_SEP}%H${FIELD_SEP}%s${FIELD_SEP}%an${FIELD_SEP}%ae${FIELD_SEP}%aI`,
    '--numstat',
  ])

  const blocks = raw.split(COMMIT_SEP).map(b => b.trim()).filter(Boolean)
  const totalCommits = blocks.length
  const truncated = totalCommits > MAX_COMMITS
  const kept = blocks.slice(0, MAX_COMMITS) // git log is newest-first

  const commits = kept.map(block => {
    const lines = block.split('\n')
    const [sha, message, author, email, date] = lines[0].split(FIELD_SEP)
    const files = []
    for (const line of lines.slice(1)) {
      const m = line.match(/^(\d+|-)\t(\d+|-)\t(.+)$/)
      if (!m) continue
      files.push({
        additions: m[1] === '-' ? 0 : parseInt(m[1], 10),
        deletions: m[2] === '-' ? 0 : parseInt(m[2], 10),
        // normalize rename syntax "src/{old => new}/f.js" to the new path
        path: m[3].replace(/\{[^}]* => ([^}]*)\}/g, '$1').replace(/^.* => /, ''),
      })
    }
    return { sha, message, author: author || '(unknown)', email, date, files }
  })

  return { commits, totalCommits, truncated }
}

export function buildContributorStats(commits) {
  const stats = {}
  for (const c of commits) {
    const key = c.author
    stats[key] ??= { name: key, commits: 0, additions: 0, deletions: 0 }
    stats[key].commits++
    for (const f of c.files) {
      stats[key].additions += f.additions
      stats[key].deletions += f.deletions
    }
  }
  return Object.values(stats).sort((a, b) => b.commits - a.commits)
}

const CLEAR_PREFIXES = /^(feat|fix|chore|docs|test|refactor|perf|build|ci)(\(.*\))?:/i
const STOP_WORDS = /^(wip|update|changes?|misc|stuff|temp|minor)\b/i

export function classifyCommit(message) {
  const msg = (message || '').trim()
  if (CLEAR_PREFIXES.test(msg)) return 'clear'
  if (STOP_WORDS.test(msg)) return 'ambiguous'
  const words = msg.split(/\s+/).filter(Boolean).length
  // Spec band: no prefix, no stop word — 6+ words is CLEAR, under 6 ambiguous.
  return words >= 6 ? 'clear' : 'ambiguous'
}

export async function getDiff(localPath, sha) {
  try {
    return await gitFor(localPath).raw(['diff', `${sha}^`, sha])
  } catch {
    // root commit has no parent — diff against the empty tree
    try {
      return await gitFor(localPath).raw(['show', '--format=', sha])
    } catch (err) {
      console.warn(`[git] diff failed for ${sha?.slice(0, 8)}: ${err?.message?.split('\n')[0]}`)
      return ''
    }
  }
}

export async function collectDiffs(localPath, commits) {
  let accumulated = ''
  let truncated = false

  for (let i = 0; i < commits.length && !truncated; i += 5) {
    const batch = commits.slice(i, i + 5)
    const diffs = await Promise.all(batch.map(c => getDiff(localPath, c.sha)))
    for (const diff of diffs) {
      const budget = MAX_DIFF_CHARS - accumulated.length
      if (budget <= 0) { truncated = true; break }
      if (diff.length > budget) {
        // An oversized single diff contributes its prefix — dropping it
        // entirely could mean escalation yields zero data.
        accumulated += diff.slice(0, budget)
        truncated = true
        break
      }
      accumulated += diff
    }
  }

  return { diffText: accumulated, truncated }
}

// File-level signals from numstat (regexing unified diff text breaks on
// renames, spaces in paths, and +++/--- collisions).
export function detectChurnFiles(commits) {
  const occurrences = {}
  const changes = {}
  for (const c of commits) {
    for (const f of c.files) {
      occurrences[f.path] = (occurrences[f.path] || 0) + 1
      changes[f.path] ??= { additions: 0, deletions: 0 }
      changes[f.path].additions += f.additions
      changes[f.path].deletions += f.deletions
    }
  }
  return Object.keys(occurrences).filter(file =>
    occurrences[file] > 3 && changes[file].deletions > changes[file].additions
  )
}

export function testFileActivity(commits) {
  let testLines = 0
  let allLines = 0
  const isTest = (p) => /\.(test|spec)\.[jt]sx?$|__tests__\//.test(p)
  for (const c of commits) {
    for (const f of c.files) {
      const lines = f.additions + f.deletions
      allLines += lines
      if (isTest(f.path)) testLines += lines
    }
  }
  return allLines === 0 ? 0 : testLines / allLines
}

export async function isGitRepo(localPath) {
  try {
    await gitFor(localPath).revparse(['--git-dir'])
    return true
  } catch {
    return false
  }
}

export const _internals = { MAX_COMMITS, MAX_DIFF_CHARS }
