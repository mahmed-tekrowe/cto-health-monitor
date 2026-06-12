# TODOS

Deferred scope from the 2026-06-11 /autoplan review of docs/design.md. Each item carries
enough context to pick up cold.

## P1 — v2 direction (user-committed at premise gate)
- [ ] **Cross-repo digest with subscriptions.** Daily/weekly AI digests for each project —
  or a combined digest across multiple projects — the CTO has subscribed to. Needs: a
  `subscriptions` table (repo_id[], cadence, channel), a scheduler (node-cron), delivery
  channels (Slack webhook first, email later), and a ranked "needs attention" ordering
  across repos. Builds directly on v1's repo registry + report engine; do NOT fork the
  analysis pipeline. Why: a CTO triaging N projects shouldn't click N times — both the
  outside voice and the market scan (Gitmore, Jellyfish are push-based) point here.
  Depends on: v1 shipped. Effort: L human / M with CC.
  When building this, also pick up the two gate-deferred items below (trend baseline +
  provider API) — they share schema and data-source work with the digest.

## P2 — valuable, not blocking
- [ ] **Trend-vs-baseline analysis.** Persist a small per-report metrics row (commit count,
  authors, churn files, theme) and feed the previous N summaries into each new report's
  prompt for delta analysis ("activity dropped 60% vs 8-week baseline"). This is the
  compounding moat ad-hoc prompting can't replicate. (Was a final-gate taste decision —
  record outcome here.) Effort: M human / S with CC.
- [ ] **Provider REST API as data source** (PRs, reviews, issues instead of/alongside
  clones). Richer "stuck project" signal (review latency, unmerged WIP), removes clone
  disk + blast radius; loses local-provider support and deep diff access. (Was a
  final-gate taste decision — record outcome here.) Effort: L human / M with CC.
- [ ] **/design-consultation** for a real visual identity (typeface, palette, density
  system). v1 ships with the minimal anti-slop baseline from the design review.
- [ ] **LLM eval harness** for report quality: fixture repos with known activity, golden
  risk-signal assertions, hallucination spot-checks. Needed before trusting reports for
  real decisions. Effort: M human / S with CC.

Gate outcomes (2026-06-11): trend-vs-baseline → DEFERRED (D3:A); provider REST API →
DEFERRED (D2:A). Both confirmed by user at the /autoplan final gate.

## From /qa (2026-06-12, deferred)
- [ ] **Friendlier copy for restart-interrupted generation errors.** A server restart
  mid-generation persists the raw abort text ("terminated") as the report error
  (analysisService catch fallback). Wrap unknown errors: "Analysis was interrupted —
  retry to generate a fresh report." Effort: S.
- [ ] **React component test infra** (jsdom + @testing-library/react) so client
  regressions like the falsy-zero leak (ISSUE-005) and done-view swap (ISSUE-004)
  get pinned by tests. Pairs with the eval-harness TODO. Effort: S/M.

## P3 — when needed
- [ ] **GitHub App / OAuth flow** — removes manual PAT management and expiry class entirely.
- [ ] **SSH key auth** for repos unreachable over HTTPS.
- [ ] **Report deletion + retention policy** (DELETE /api/reports/:id).
- [ ] **Shareable report URLs / export** (PDF or markdown) for forwarding to the team.
- [ ] **Mobile/responsive layouts** — v1 is intentionally desktop-first. (/qa 2026-06-12: report table last column clips at 375px — fold into this work.)
- [ ] **Docker packaging** for non-Node users.
- [ ] **Auth middleware** if the tool ever leaves localhost.
