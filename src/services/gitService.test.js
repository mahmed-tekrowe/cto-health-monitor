import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { execSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import {
  getCommitsWithStats, buildContributorStats, classifyCommit,
  collectDiffs, validateRemoteUrl, isGitRepo, _internals,
} from './gitService.js'

let fixtureDir

function git(cmd, cwd = fixtureDir) {
  execSync(`git ${cmd}`, { cwd, env: { ...process.env, GIT_AUTHOR_DATE: '', GIT_COMMITTER_DATE: '' }, stdio: 'pipe' })
}

function commit(message, file, content, { author = 'Alice|Pipe <alice@x.com>' } = {}) {
  fs.writeFileSync(path.join(fixtureDir, file), content)
  git(`add .`)
  execSync(`git commit -m "${message.replace(/"/g, '\\"')}" --author="${author}"`, {
    cwd: fixtureDir, stdio: 'pipe',
  })
}

beforeAll(() => {
  fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chm-git-'))
  git(`init -b main`, fixtureDir)
  git(`config user.email test@test.com`)
  git(`config user.name Tester`)
  commit('feat: initial | setup with a pipe in subject', 'a.txt', 'one\n')
  commit('wip', 'a.txt', 'one\ntwo\n')
  commit('refactor: restructure the data layer for clarity', 'b.txt', 'data\n')
  // merge commit (should be excluded by --no-merges)
  git(`checkout -b feature`)
  commit('feat: branch work', 'c.txt', 'c\n')
  git(`checkout main`)
  git(`merge feature --no-ff -m "Merge branch feature"`)
})

afterAll(() => {
  fs.rmSync(fixtureDir, { recursive: true, force: true })
})

describe('getCommitsWithStats', () => {
  it('parses subjects containing | correctly (\\x1f separator)', async () => {
    const { commits } = await getCommitsWithStats(fixtureDir, 'main', '2000-01-01T00:00:00Z', '2050-01-01T00:00:00Z')
    const first = commits.find(c => c.message.includes('pipe in subject'))
    expect(first).toBeDefined()
    expect(first.message).toBe('feat: initial | setup with a pipe in subject')
    expect(first.author).toBe('Alice|Pipe')
    expect(first.email).toBe('alice@x.com')
    expect(first.sha).toMatch(/^[0-9a-f]{40}$/)
  })

  it('excludes merge commits', async () => {
    const { commits } = await getCommitsWithStats(fixtureDir, 'main', '2000-01-01T00:00:00Z', '2050-01-01T00:00:00Z')
    expect(commits.some(c => c.message.startsWith('Merge'))).toBe(false)
  })

  it('returns per-commit numstat files', async () => {
    const { commits } = await getCommitsWithStats(fixtureDir, 'main', '2000-01-01T00:00:00Z', '2050-01-01T00:00:00Z')
    const wip = commits.find(c => c.message === 'wip')
    expect(wip.files).toEqual([{ additions: 1, deletions: 0, path: 'a.txt' }])
  })

  it('returns zero commits for an empty range', async () => {
    const { commits, totalCommits } = await getCommitsWithStats(fixtureDir, 'main', '1990-01-01T00:00:00Z', '1990-12-31T00:00:00Z')
    expect(commits).toEqual([])
    expect(totalCommits).toBe(0)
  })
})

describe('buildContributorStats', () => {
  it('aggregates from the same (truncated) commit set it is given', () => {
    const commits = [
      { author: 'A', files: [{ additions: 10, deletions: 2, path: 'x' }] },
      { author: 'A', files: [{ additions: 1, deletions: 1, path: 'y' }] },
      { author: 'B', files: [] },
    ]
    const stats = buildContributorStats(commits)
    expect(stats).toEqual([
      { name: 'A', commits: 2, additions: 11, deletions: 3 },
      { name: 'B', commits: 1, additions: 0, deletions: 0 },
    ])
  })
})

describe('classifyCommit', () => {
  it('treats conventional prefixes as clear', () => {
    expect(classifyCommit('fix: handle a|b case')).toBe('clear')
    expect(classifyCommit('feat(scope): add thing')).toBe('clear')
  })
  it('treats stop-words as ambiguous regardless of length', () => {
    expect(classifyCommit('update some stuff in many many many words here')).toBe('ambiguous')
    expect(classifyCommit('wip')).toBe('ambiguous')
  })
  it('defines the 6-8 word band as clear (spec hole closed)', () => {
    expect(classifyCommit('added the new login page for users')).toBe('clear') // 7 words
    expect(classifyCommit('handle empty cart checkout edge case properly')).toBe('clear') // 7 words
    expect(classifyCommit('fixed the thing')).toBe('ambiguous') // 3 words
  })
  it('counts words across double spaces correctly', () => {
    expect(classifyCommit('one  two  three  four  five  six')).toBe('clear')
  })
})

describe('collectDiffs', () => {
  it('keeps a truncated prefix of an oversized diff instead of dropping it', async () => {
    const bigDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chm-bigdiff-'))
    git('init -b main', bigDir)
    execSync('git config user.email t@t.com && git config user.name T', { cwd: bigDir })
    const big = 'x'.repeat(80) + '\n'
    fs.writeFileSync(path.join(bigDir, 'big.txt'), big.repeat(1200)) // ~97k chars of diff
    execSync('git add . && git commit -m "feat: huge file"', { cwd: bigDir, stdio: 'pipe' })
    const sha = execSync('git rev-parse HEAD', { cwd: bigDir }).toString().trim()

    const { diffText, truncated } = await collectDiffs(bigDir, [{ sha }])
    expect(truncated).toBe(true)
    expect(diffText.length).toBeGreaterThan(0)
    expect(diffText.length).toBeLessThanOrEqual(_internals.MAX_DIFF_CHARS)
    fs.rmSync(bigDir, { recursive: true, force: true })
  })
})

describe('validateRemoteUrl', () => {
  it('rejects non-https schemes (command-execution transports)', () => {
    expect(validateRemoteUrl('ext::sh -c whoami', 'github').ok).toBe(false)
    expect(validateRemoteUrl('file:///etc/passwd', 'github').ok).toBe(false)
    expect(validateRemoteUrl('ssh://git@github.com/o/r.git', 'github').ok).toBe(false)
    expect(validateRemoteUrl('http://github.com/o/r.git', 'github').ok).toBe(false)
  })
  it('pins the host per provider (token must not travel elsewhere)', () => {
    expect(validateRemoteUrl('https://evil.com/o/r.git', 'github').ok).toBe(false)
    expect(validateRemoteUrl('https://gitlab.com/o/r.git', 'github').ok).toBe(false)
    expect(validateRemoteUrl('https://github.com/o/r.git', 'github').ok).toBe(true)
    expect(validateRemoteUrl('https://gitlab.com/o/r.git', 'gitlab').ok).toBe(true)
    expect(validateRemoteUrl('https://bitbucket.org/o/r.git', 'bitbucket').ok).toBe(true)
  })
  it('rejects embedded credentials', () => {
    expect(validateRemoteUrl('https://oauth2:tok@github.com/o/r.git', 'github').ok).toBe(false)
  })
})

describe('isGitRepo', () => {
  it('detects git repos and rejects plain dirs', async () => {
    expect(await isGitRepo(fixtureDir)).toBe(true)
    const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'chm-plain-'))
    expect(await isGitRepo(plain)).toBe(false)
    fs.rmSync(plain, { recursive: true, force: true })
  })
})
