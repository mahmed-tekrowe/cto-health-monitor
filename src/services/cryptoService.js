import crypto from 'crypto'
import { getCryptoSalt } from '../db.js'

const ALGORITHM = 'aes-256-gcm'
const IV_LENGTH = 12
const AUTH_TAG_LENGTH = 16

// Typed error so routes can map decrypt failures to a 422 "re-enter token"
// instead of a generic 500. Fires when APP_SECRET changed or the row is corrupt.
export class TokenDecryptError extends Error {
  constructor(message) {
    super(message)
    this.name = 'TokenDecryptError'
  }
}

// scryptSync costs 50-100ms and blocks the event loop — derive once per
// (secret, salt) pair and cache. Salt comes from the DB meta table.
let cachedKey = null
let cachedInputs = null

function getKey() {
  const secret = process.env.APP_SECRET
  if (!secret || secret.trim().length < 32) {
    throw new Error('APP_SECRET env var is required and must be at least 32 characters')
  }
  const salt = getCryptoSalt()
  const inputs = `${secret}:${salt}`
  if (cachedInputs !== inputs) {
    cachedKey = crypto.scryptSync(secret, salt, 32)
    cachedInputs = inputs
  }
  return cachedKey
}

export function resetKeyCache() {
  cachedKey = null
  cachedInputs = null
}

export function encrypt(plaintext) {
  if (!plaintext) return null
  const key = getKey()
  const iv = crypto.randomBytes(IV_LENGTH)
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH })
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`
}

export function decrypt(stored) {
  if (!stored) return null
  const key = getKey()
  const [ivHex, authTagHex, ciphertextHex] = stored.split(':')
  if (!ivHex || !authTagHex || !ciphertextHex) {
    throw new TokenDecryptError('Stored token has an invalid format — re-enter the token for this repo')
  }
  try {
    const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, 'hex'), {
      authTagLength: AUTH_TAG_LENGTH,
    })
    decipher.setAuthTag(Buffer.from(authTagHex, 'hex'))
    return decipher.update(Buffer.from(ciphertextHex, 'hex'), undefined, 'utf8') + decipher.final('utf8')
  } catch {
    throw new TokenDecryptError('Token cannot be decrypted — APP_SECRET changed? Re-enter the token for this repo')
  }
}
