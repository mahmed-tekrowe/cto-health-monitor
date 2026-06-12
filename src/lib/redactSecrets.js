// Single chokepoint for scrubbing secrets from any string that leaves the
// service layer (persisted errors, logs, SSE payloads). Git errors embed the
// full authenticated URL; without this the PAT lands in the DB and the UI.

const PATTERNS = [
  // userinfo in URLs: https://user:secret@host or https://token@host
  /(https?:\/\/)[^\s/@]+@/gi,
  // GitHub tokens (classic + fine-grained)
  /\bghp_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bgho_[A-Za-z0-9]{20,}\b/g,
  // GitLab tokens
  /\bglpat-[A-Za-z0-9_-]{15,}\b/g,
  // Bitbucket app passwords are unprefixed; userinfo rule above covers their use.
  // LLM API keys, in case an SDK error ever echoes one
  /\bsk-ant-[A-Za-z0-9_-]{10,}\b/g,
  // Google API keys (Gemini / AI Studio)
  /\bAIza[0-9A-Za-z_-]{30,}\b/g,
]

export function redactSecrets(input) {
  if (input == null) return input
  let text = typeof input === 'string' ? input : String(input.message ?? input)
  text = text.replace(PATTERNS[0], '$1[REDACTED]@')
  for (const pattern of PATTERNS.slice(1)) {
    text = text.replace(pattern, '[REDACTED]')
  }
  return text
}
