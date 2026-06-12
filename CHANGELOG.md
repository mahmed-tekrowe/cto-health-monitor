# Changelog

## v1.0.0.1 — 2026-06-12

- Partial reports survive failures: if generation fails mid-stream (e.g. a Gemini
  free-tier 503), whatever already streamed stays on screen with the error shown
  above it — and is persisted, so refreshing or revisiting the report shows the
  partial prose instead of losing it.

## v1.0.0.0 — 2026-06-12

First public release of **CTO Health Monitor** — AI-powered git activity reports
for a CTO supervising multiple projects. Self-hosted, free to run (Gemini free tier).

### Features
- Managed repo registry: GitHub / GitLab / Bitbucket (HTTPS + PAT) and local-path repos
- Access tokens AES-256-GCM encrypted at rest; never returned by the API; clone/fetch
  credentials injected via GIT_ASKPASS (never in `.git/config` or `ps`); all error
  surfaces scrubbed of secrets
- Layered AI analysis: commit messages first, code diffs only when >20% of commits
  are ambiguous; 100-commit / 50k-diff-char budgets with honest coverage disclosure
- Live report streaming (SSE): progress stepper → prose streams as the AI writes →
  structured fields (risk signals, next focus, contributor themes) persisted to SQLite
- Mid-stream refresh restores progress + accumulated prose (snapshot-on-attach registry)
- Report history with repo filter and pagination; timezone-correct presets
- Powered by Google Gemini (`gemini-2.5-flash` free tier by default; any Gemini model
  via `GEMINI_MODEL` — no code change to upgrade)
- Hardened for local use: 127.0.0.1 bind, Host-header guard (DNS rebinding),
  https-only remote URLs pinned per provider, realpath containment for local repos
- 62-spec test suite (crypto, redaction, mutex, stream registry, git parsing
  fixtures, API contract, crash recovery)

### Provenance
Designed via gstack /office-hours, reviewed by /autoplan (CEO, design, eng, DX
phases — see docs/design.md), QA'd via /qa (health score 99, see commit history
ISSUE-001..006).
