import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import request from 'supertest'
import { execSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'

let tmpDir, fixtureRepo, app, db

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chm-api-'))
  process.env.APP_SECRET = 'test-secret-'.padEnd(40, 'x')
  process.env.ALLOWED_BASE_PATH = tmpDir
  process.env.DATA_DIR = path.join(tmpDir, 'data')
  // never let a real key from the shell leak into tests
  process.env.GEMINI_API_KEY = 'test-key-not-real'

  fixtureRepo = path.join(tmpDir, 'fixture-repo')
  fs.mkdirSync(fixtureRepo)
  execSync('git init -b main && git config user.email t@t.com && git config user.name T', { cwd: fixtureRepo, stdio: 'pipe' })
  fs.writeFileSync(path.join(fixtureRepo, 'f.txt'), 'hello\n')
  execSync('git add . && git commit -m "feat: first commit for fixtures"', { cwd: fixtureRepo, stdio: 'pipe' })

  const dbModule = await import('../db.js')
  db = dbModule
  dbModule.initDb(path.join(tmpDir, 'api-test.db'))
  const { createApp } = await import('../server.js')
  app = createApp()
})

afterAll(() => {
  db.closeDb()
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

const sleep = (ms) => new Promise(r => setTimeout(r, ms))

describe('POST /api/repos (validation)', () => {
  it('rejects missing title', async () => {
    const res = await request(app).post('/api/repos').send({ provider: 'local', local_path: fixtureRepo })
    expect(res.status).toBe(400)
    expect(res.body.error).toMatch(/title/)
  })

  it('rejects unknown provider', async () => {
    const res = await request(app).post('/api/repos').send({ title: 'x', provider: 'svn' })
    expect(res.status).toBe(400)
  })

  it('rejects command-execution git transports', async () => {
    for (const url of ['ext::sh -c whoami', 'file:///etc/passwd', 'ssh://git@github.com/o/r.git']) {
      const res = await request(app).post('/api/repos').send({ title: 'x', provider: 'github', remote_url: url })
      expect(res.status, url).toBe(400)
    }
  })

  it('rejects wrong host for provider (token pinning)', async () => {
    const res = await request(app).post('/api/repos').send({ title: 'x', provider: 'github', remote_url: 'https://evil.com/o/r.git' })
    expect(res.status).toBe(400)
    expect(res.body.error).toMatch(/github\.com/)
  })

  it('rejects local_path outside ALLOWED_BASE_PATH with a self-service hint', async () => {
    const res = await request(app).post('/api/repos').send({ title: 'x', provider: 'local', local_path: os.tmpdir() === tmpDir ? '/' : os.homedir() })
    expect(res.status).toBe(400)
    expect(res.body.error).toMatch(/ALLOWED_BASE_PATH/)
  })

  it('rejects a symlink escaping the allowed base', async () => {
    const link = path.join(tmpDir, 'sneaky-link')
    fs.symlinkSync(path.dirname(tmpDir), link)
    const res = await request(app).post('/api/repos').send({ title: 'x', provider: 'local', local_path: link })
    expect(res.status).toBe(400)
  })

  it('rejects a non-git local directory', async () => {
    const plain = path.join(tmpDir, 'plain')
    fs.mkdirSync(plain, { recursive: true })
    const res = await request(app).post('/api/repos').send({ title: 'x', provider: 'local', local_path: plain })
    expect(res.status).toBe(400)
    expect(res.body.error).toMatch(/not a git repository/)
  })

  it('409s on duplicate remote_url', async () => {
    db.getDb().prepare(`INSERT INTO repos (id, title, provider, remote_url, local_path) VALUES ('repo_dup','dup','github','https://github.com/o/dup.git','/tmp/x')`).run()
    const res = await request(app).post('/api/repos').send({ title: 'x', provider: 'github', remote_url: 'https://github.com/o/dup.git' })
    expect(res.status).toBe(409)
  })
})

describe('repos CRUD + token contract', () => {
  let repoId

  it('creates a local repo (201, ready, no token)', async () => {
    const res = await request(app).post('/api/repos').send({
      title: 'Fixture', provider: 'local', local_path: fixtureRepo, access_token: 'ghp_localtok123456789012345',
    })
    expect(res.status).toBe(201)
    expect(res.body.clone_status).toBe('ready')
    expect(res.body.has_token).toBe(true)
    expect(JSON.stringify(res.body)).not.toContain('ghp_localtok123456789012345')
    repoId = res.body.id
  })

  it('lists repos with report_count and last_report_at', async () => {
    const res = await request(app).get('/api/repos')
    expect(res.status).toBe(200)
    const repo = res.body.find(r => r.id === repoId)
    expect(repo.report_count).toBe(0)
    expect(repo).toHaveProperty('last_report_at')
    expect(repo).not.toHaveProperty('access_token')
  })

  it('PUT omitting access_token keeps the stored token', async () => {
    const res = await request(app).put(`/api/repos/${repoId}`).send({ title: 'Fixture renamed' })
    expect(res.status).toBe(200)
    expect(res.body.title).toBe('Fixture renamed')
    expect(res.body.has_token).toBe(true)
  })

  it('PUT access_token:"" clears the token', async () => {
    const res = await request(app).put(`/api/repos/${repoId}`).send({ access_token: '' })
    expect(res.body.has_token).toBe(false)
  })

  it('PUT with a new token re-encrypts', async () => {
    const res = await request(app).put(`/api/repos/${repoId}`).send({ access_token: 'ghp_replacement0123456789012' })
    expect(res.body.has_token).toBe(true)
  })

  it('404s on unknown repo', async () => {
    expect((await request(app).get('/api/repos/repo_nope')).status).toBe(404)
    expect((await request(app).put('/api/repos/repo_nope').send({ title: 'x' })).status).toBe(404)
    expect((await request(app).delete('/api/repos/repo_nope')).status).toBe(404)
  })

  it('DELETE never removes a user-supplied local directory', async () => {
    const res = await request(app).delete(`/api/repos/${repoId}`)
    expect(res.status).toBe(204)
    expect(fs.existsSync(path.join(fixtureRepo, 'f.txt'))).toBe(true)
    expect((await request(app).get(`/api/repos/${repoId}`)).status).toBe(404)
  })
})

describe('report generation contract', () => {
  let repoId

  beforeAll(async () => {
    const res = await request(app).post('/api/repos').send({ title: 'GenFixture', provider: 'local', local_path: fixtureRepo })
    repoId = res.body.id
  })

  it('404s for an unknown repo', async () => {
    const res = await request(app).post('/api/reports/generate').send({ repo_id: 'repo_nope', from: '2026-01-01T00:00:00Z', to: '2026-01-02T00:00:00Z' })
    expect(res.status).toBe(404)
  })

  it('400s on invalid or reversed date instants', async () => {
    let res = await request(app).post('/api/reports/generate').send({ repo_id: repoId, from: 'banana', to: '2026-01-02T00:00:00Z' })
    expect(res.status).toBe(400)
    res = await request(app).post('/api/reports/generate').send({ repo_id: repoId, from: '2026-02-01T00:00:00Z', to: '2026-01-01T00:00:00Z' })
    expect(res.status).toBe(400)
    expect(res.body.error).toMatch(/before/)
  })

  it('422s while a repo is still cloning, with a wait message', async () => {
    db.getDb().prepare(`INSERT INTO repos (id, title, provider, remote_url, local_path, clone_status) VALUES ('repo_cloning','c','github','https://github.com/o/c.git','/tmp/c','cloning')`).run()
    const res = await request(app).post('/api/reports/generate').send({ repo_id: 'repo_cloning', from: '2026-01-01T00:00:00Z', to: '2026-01-02T00:00:00Z' })
    expect(res.status).toBe(422)
    expect(res.body.error).toMatch(/cloning/)
  })

  it('422s for a clone-failed repo with the retry instruction', async () => {
    db.getDb().prepare(`UPDATE repos SET clone_status='error' WHERE id='repo_cloning'`).run()
    const res = await request(app).post('/api/reports/generate').send({ repo_id: 'repo_cloning', from: '2026-01-01T00:00:00Z', to: '2026-01-02T00:00:00Z' })
    expect(res.status).toBe(422)
    expect(res.body.error).toMatch(/retry/)
  })

  it('returns 202 and surfaces no-commits as an ASYNC error (status + stream terminal)', async () => {
    const res = await request(app).post('/api/reports/generate').send({
      repo_id: repoId, from: '1990-01-01T00:00:00Z', to: '1990-12-31T00:00:00Z',
    })
    expect(res.status).toBe(202)
    const reportId = res.body.id

    let report
    for (let i = 0; i < 30; i++) {
      await sleep(100)
      report = (await request(app).get(`/api/reports/${reportId}`)).body
      if (report.status !== 'pending') break
    }
    expect(report.status).toBe('error')
    expect(report.error).toMatch(/No commits/)

    // attach-after-terminal must emit the error event immediately, never hang
    const stream = await request(app).get(`/api/reports/stream/${reportId}`)
    expect(stream.headers['content-type']).toMatch(/text\/event-stream/)
    expect(stream.text).toContain('event: error')
    expect(stream.text).toContain('No commits')
  })

  it('lists reports with repo_title and filters by repo_id', async () => {
    const res = await request(app).get(`/api/reports?repo_id=${repoId}`)
    expect(res.status).toBe(200)
    expect(res.body.length).toBeGreaterThan(0)
    expect(res.body[0].repo_title).toBe('GenFixture')
  })

  it('404s stream for unknown report', async () => {
    expect((await request(app).get('/api/reports/stream/rpt_nope')).status).toBe(404)
  })

  it('replays persisted partial prose before the error event (mid-stream failure)', async () => {
    db.getDb().prepare(`
      INSERT INTO reports (id, repo_id, from_date, to_date, status, error, summary)
      VALUES ('rpt_partial', ?, '2026-01-01', '2026-01-02', 'error',
              'Gemini is temporarily overloaded (503)', 'The team focused on auth and')
    `).run(repoId)
    const stream = await request(app).get('/api/reports/stream/rpt_partial')
    const snapshotIdx = stream.text.indexOf('event: snapshot')
    const errorIdx = stream.text.indexOf('event: error')
    expect(snapshotIdx).toBeGreaterThanOrEqual(0)
    expect(errorIdx).toBeGreaterThan(snapshotIdx)
    expect(stream.text).toContain('The team focused on auth and')
    expect(stream.text).toContain('overloaded (503)')
  })
})

describe('host-header guard (DNS rebinding)', () => {
  it('403s non-localhost Host headers', async () => {
    const res = await request(app).get('/api/repos').set('Host', 'evil.example.com')
    expect(res.status).toBe(403)
  })
})

describe('crash recovery on startup', () => {
  it('marks ALL pending reports error and resets cloning repos', async () => {
    const d = db.getDb()
    d.prepare(`INSERT INTO repos (id, title, provider, remote_url, local_path, clone_status) VALUES ('repo_crash','x','github','https://github.com/o/crash.git','/tmp/crash','cloning')`).run()
    d.prepare(`INSERT INTO reports (id, repo_id, from_date, to_date, status) VALUES ('rpt_crash','repo_crash','2026-01-01','2026-01-02','pending')`).run()

    db.closeDb()
    db.initDb(path.join(tmpDir, 'api-test.db'))

    const d2 = db.getDb()
    expect(d2.prepare(`SELECT status, error FROM reports WHERE id='rpt_crash'`).get()).toMatchObject({
      status: 'error', error: expect.stringMatching(/interrupted/i),
    })
    expect(d2.prepare(`SELECT clone_status FROM repos WHERE id='repo_crash'`).get().clone_status).toBe('error')
  })
})
