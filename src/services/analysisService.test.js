import { describe, it, expect } from 'vitest'
import { extractTrailingJson, stripTrailingJson } from './analysisService.js'

const REPORT = `The team focused on auth.

**Risk signals**: none observed.

\`\`\`js
const example = 'inner fenced block from summarized code'
\`\`\`

\`\`\`json
{"summary": "Auth work", "contributors": [], "activity_theme": "feature", "risk_signals": [], "next_focus": "Review the auth rollout"}
\`\`\``

describe('extractTrailingJson', () => {
  it('extracts the LAST fenced json block, ignoring inner code fences', () => {
    const parsed = extractTrailingJson(REPORT)
    expect(parsed.summary).toBe('Auth work')
    expect(parsed.next_focus).toBe('Review the auth rollout')
  })

  it('returns null for unterminated fences (max_tokens truncation)', () => {
    const truncated = REPORT.slice(0, REPORT.length - 10)
    expect(extractTrailingJson(truncated)).toBeNull()
  })

  it('returns null when required keys are missing', () => {
    expect(extractTrailingJson('```json\n{"foo": 1}\n```')).toBeNull()
  })

  it('returns null when no json block exists', () => {
    expect(extractTrailingJson('plain prose only')).toBeNull()
  })
})

describe('stripTrailingJson', () => {
  it('removes only the last json block, preserving prose and inner fences', () => {
    const prose = stripTrailingJson(REPORT)
    expect(prose).toContain('The team focused on auth.')
    expect(prose).toContain('inner fenced block')
    expect(prose).not.toContain('"next_focus"')
  })

  it('is a no-op when no json block exists', () => {
    expect(stripTrailingJson('plain')).toBe('plain')
  })
})
