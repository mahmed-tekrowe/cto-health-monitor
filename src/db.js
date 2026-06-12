import Database from 'better-sqlite3'
import crypto from 'crypto'
import path from 'path'
import fs from 'fs'
import { dbPath, reposDir } from './paths.js'

let db

export function getDb() {
  if (!db) throw new Error('Database not initialized. Call initDb() first.')
  return db
}

// Versioned migrations via PRAGMA user_version. CREATE IF NOT EXISTS cannot
// alter an existing install; every schema change from here on is a new entry.
const MIGRATIONS = [
  // v1 — full initial schema
  (d) => {
    d.exec(`
      CREATE TABLE meta (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE repos (
        id               TEXT PRIMARY KEY,
        title            TEXT NOT NULL,
        description      TEXT,
        provider         TEXT NOT NULL CHECK(provider IN ('github','gitlab','bitbucket','local')),
        remote_url       TEXT UNIQUE,
        local_path       TEXT NOT NULL,
        default_branch   TEXT NOT NULL DEFAULT 'main',
        access_token     TEXT,
        token_expires_at TEXT,
        clone_status     TEXT NOT NULL DEFAULT 'ready'
                           CHECK(clone_status IN ('cloning','ready','error')),
        clone_error      TEXT,
        last_fetched_at  TEXT,
        created_at       TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE reports (
        id              TEXT PRIMARY KEY,
        repo_id         TEXT NOT NULL REFERENCES repos(id) ON DELETE CASCADE,
        from_date       TEXT NOT NULL,
        to_date         TEXT NOT NULL,
        contributors    TEXT,
        summary         TEXT,
        next_focus      TEXT,
        activity_theme  TEXT,
        risk_signals    TEXT,
        analysis_depth  TEXT CHECK(analysis_depth IN ('commits','diff')),
        commit_count    INTEGER,
        total_commits   INTEGER,
        truncated       INTEGER DEFAULT 0,
        status          TEXT NOT NULL DEFAULT 'pending'
                          CHECK(status IN ('pending','done','error')),
        error           TEXT,
        created_at      TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX idx_reports_repo_created ON reports(repo_id, created_at DESC);
    `)
    // Random per-install salt lives IN the database so it can never be
    // orphaned from the encrypted tokens it protects.
    d.prepare(`INSERT INTO meta (key, value) VALUES ('crypto_salt', ?)`)
      .run(crypto.randomBytes(16).toString('hex'))
  },
]

export function initDb(customPath) {
  const file = customPath || dbPath()
  const dir = path.dirname(file)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })

  db = new Database(file)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')

  const current = db.pragma('user_version', { simple: true })
  if (current < MIGRATIONS.length) {
    if (current > 0) {
      console.log(`[db] schema v${current}, app needs v${MIGRATIONS.length} — migrating ${file}`)
    }
    const migrate = db.transaction(() => {
      for (let v = current; v < MIGRATIONS.length; v++) MIGRATIONS[v](db)
      db.pragma(`user_version = ${MIGRATIONS.length}`)
    })
    migrate()
  }

  recoverFromCrash(db)
  console.log(`[db] ready at ${file} (schema v${MIGRATIONS.length})`)
  return db
}

// Startup recovery. Single-process tool: at boot, NO generation or clone can
// be live, so every pending report and every 'cloning' repo is crash debris.
// (A time window here would miss reports created minutes before the crash.)
function recoverFromCrash(d) {
  const reports = d.prepare(`
    UPDATE reports SET status='error', error='Generation interrupted by server restart'
    WHERE status='pending'
  `).run()
  if (reports.changes > 0) console.log(`[db] marked ${reports.changes} interrupted report(s) as error`)

  const stuck = d.prepare(`SELECT id, local_path FROM repos WHERE clone_status='cloning'`).all()
  for (const repo of stuck) {
    d.prepare(`UPDATE repos SET clone_status='error', clone_error='Clone interrupted by server restart — edit the repo to retry', updated_at=datetime('now') WHERE id=?`)
      .run(repo.id)
    removePartialClone(repo.local_path)
  }
  if (stuck.length > 0) console.log(`[db] reset ${stuck.length} interrupted clone(s) to error`)
}

// Only ever delete directories strictly inside DATA_DIR/repos — belt and
// braces against a corrupted local_path row pointing somewhere else.
export function removePartialClone(localPath) {
  try {
    const base = fs.realpathSync(reposDir())
    const target = fs.existsSync(localPath) ? fs.realpathSync(localPath) : null
    if (!target) return
    const rel = path.relative(base, target)
    if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return
    fs.rmSync(target, { recursive: true, force: true })
  } catch {
    // best-effort cleanup; never crash startup over it
  }
}

export function getCryptoSalt() {
  const row = getDb().prepare(`SELECT value FROM meta WHERE key='crypto_salt'`).get()
  if (!row) throw new Error('crypto_salt missing from meta table — database is corrupt')
  return row.value
}

export function closeDb() {
  if (db) { db.close(); db = undefined }
}
