import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { initDb, closeDb } from '../db.js'
import { encrypt, decrypt, resetKeyCache, TokenDecryptError } from './cryptoService.js'

const SECRET = 'a'.repeat(40)
let tmpDir

beforeAll(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chm-crypto-'))
  process.env.APP_SECRET = SECRET
  initDb(path.join(tmpDir, 'test.db'))
})

afterAll(() => {
  closeDb()
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

describe('cryptoService', () => {
  it('round-trips a token', () => {
    resetKeyCache()
    const stored = encrypt('ghp_supersecret123')
    expect(stored).not.toContain('ghp_supersecret123')
    expect(decrypt(stored)).toBe('ghp_supersecret123')
  })

  it('returns null for empty input', () => {
    expect(encrypt('')).toBeNull()
    expect(decrypt(null)).toBeNull()
  })

  it('throws TokenDecryptError on tampered ciphertext', () => {
    const stored = encrypt('ghp_supersecret123')
    const [iv, tag, ct] = stored.split(':')
    const flipped = ct.slice(0, -2) + (ct.slice(-2) === '00' ? '11' : '00')
    expect(() => decrypt(`${iv}:${tag}:${flipped}`)).toThrow(TokenDecryptError)
  })

  it('throws TokenDecryptError when APP_SECRET changed', () => {
    const stored = encrypt('ghp_supersecret123')
    process.env.APP_SECRET = 'b'.repeat(40)
    resetKeyCache()
    expect(() => decrypt(stored)).toThrow(TokenDecryptError)
    process.env.APP_SECRET = SECRET
    resetKeyCache()
  })

  it('throws TokenDecryptError on malformed stored format', () => {
    expect(() => decrypt('not-a-valid-format')).toThrow(TokenDecryptError)
  })

  it('rejects an APP_SECRET shorter than 32 chars', () => {
    process.env.APP_SECRET = 'short'
    resetKeyCache()
    expect(() => encrypt('x')).toThrow(/32 characters/)
    process.env.APP_SECRET = SECRET
    resetKeyCache()
  })
})
