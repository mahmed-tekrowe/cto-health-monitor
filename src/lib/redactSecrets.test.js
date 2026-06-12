import { describe, it, expect } from 'vitest'
import { redactSecrets } from './redactSecrets.js'

// Regression-class spec: no token substring may survive into any persisted
// error, log line, or SSE payload.
describe('redactSecrets', () => {
  it('strips userinfo from authenticated URLs', () => {
    const msg = "fatal: unable to access 'https://oauth2:ghp_abc123DEF456ghi789jkl@github.com/org/repo.git/'"
    const out = redactSecrets(msg)
    expect(out).not.toContain('ghp_abc123DEF456ghi789jkl')
    expect(out).not.toContain('oauth2:')
    expect(out).toContain('github.com/org/repo.git')
  })

  it('strips bare GitHub classic and fine-grained tokens', () => {
    const out = redactSecrets('token ghp_aaaaaaaaaaaaaaaaaaaaaaaa and github_pat_11AAAAAAA0aaaaaaaaaaaaaaa')
    expect(out).not.toContain('ghp_aaaaaaaaaaaaaaaaaaaaaaaa')
    expect(out).not.toContain('github_pat_11AAAAAAA0aaaaaaaaaaaaaaa')
  })

  it('strips GitLab tokens and LLM API keys', () => {
    const out = redactSecrets('glpat-aaaaaaaaaaaaaaaaaaaa sk-ant-api03-xxxxxxxxxxxx AIzaSyA1234567890abcdefghijklmnopqrstu')
    expect(out).not.toContain('glpat-aaaaaaaaaaaaaaaaaaaa')
    expect(out).not.toContain('sk-ant-api03-xxxxxxxxxxxx')
    expect(out).not.toContain('AIzaSyA1234567890abcdefghijklmnopqrstu')
  })

  it('handles Error objects and null', () => {
    expect(redactSecrets(new Error('https://x:ghp_aaaaaaaaaaaaaaaaaaaaaaaa@h.com'))).not.toContain('ghp_')
    expect(redactSecrets(null)).toBeNull()
  })
})
