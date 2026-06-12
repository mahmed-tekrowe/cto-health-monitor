# CTO Health Monitor

AI-powered git activity reports for a CTO supervising multiple projects. Register
repos once (tokens encrypted at rest), then generate interpreted health reports —
what the team worked on, risk signals, and the one thing to look into next —
streamed live as the AI writes them.

Layered analysis keeps it fast and cheap: commit messages first; code diffs only
when commit messages are too vague to trust.

> **Security note:** this tool stores access tokens for your repos and runs with
> no authentication. It binds to `127.0.0.1` only — **never expose it to the
> internet** (no tunnels, no `--host`, no port forwarding) without adding auth.

## Prerequisites

- **Node.js ≥ 20** (see `.nvmrc`; `nvm use` picks it up). `better-sqlite3` is a
  native module — macOS needs Xcode Command Line Tools, Linux needs `build-essential` + `python3`.
- **git** on your PATH (the analyzer shells out to it).
- A **Gemini API key** — create a free one (no card needed) at <https://aistudio.google.com/apikey>.

## Install

```sh
git clone <this-repo> && cd ai-dev-framework
npm install            # workspaces: installs server + client deps in one go
cp .env.example .env
openssl rand -hex 32   # paste the output as APP_SECRET in .env
# paste your free Gemini key as GEMINI_API_KEY in .env
npm run dev
```

The server validates your `.env` at startup and tells you exactly what's missing.
**Open <http://localhost:5173>** (port 3001 is the API; it will point you to 5173 if you land there).

## Quickstart — first report in under a minute, no tokens needed

1. Open <http://localhost:5173> → **Repos → Register repo**
2. Provider: **Local path** — enter the path of any git repo on your machine
   (this checkout works: the absolute path of this directory)
3. Back on **Reports**, pick the repo, keep **This Week**, hit **Generate report**
4. Watch the analysis stream: fetch → classify → (maybe) read diffs → written report

Once that works, register your real remote repos with tokens (below).

## Access tokens for private repos

| Provider | What to create | Required scope |
|---|---|---|
| GitHub | Fine-grained PAT (Settings → Developer settings) | **Contents: Read** on the repo — read-only is all this tool needs |
| GitHub (classic) | Classic PAT | `repo` scope |
| GitLab | Project access token or PAT | `read_repository` |
| Bitbucket | **Repository Access Token** | Repository: Read. ⚠ App Passwords will NOT work (they require a username) |

Set the optional **token expiry date** on the repo form — the UI warns you before
fetches start failing. Tokens are AES-256-GCM encrypted at rest and never returned
by the API. Clone/fetch credentials are passed via `GIT_ASKPASS` (never written to
`.git/config`, never visible in `ps`). All error messages are scrubbed of secrets.

## Production mode

```sh
npm run build   # builds the React client into dist/
npm start       # Express serves the app + API on http://127.0.0.1:3001
```

("Cannot GET /" on 3001 means you haven't run `npm run build` yet — dev mode uses 5173.)

## Configuration

Everything lives in `.env` — see [.env.example](.env.example) for per-variable docs.
Highlights:

- `PORT` — API port; the Vite dev proxy follows it automatically.
- `GEMINI_MODEL` — defaults to `gemini-2.5-flash` (free tier, ~1,500 requests/day).
  When you move to paid, set `gemini-2.5-pro` (or any current Gemini model id) — no code change.
- `DB_PATH` / `DATA_DIR` — relative paths resolve against the project root, not your
  shell's cwd. The startup log prints the resolved absolute paths.
- `ALLOWED_BASE_PATH` — local-provider repos must live under this directory
  (default: your home dir). The error message tells you when to set it.

## Data, backup, reset

- Everything lives under `./data/`: `reports.db` (SQLite — repos, reports, the
  encryption salt) and `repos/` (server-managed clones).
- **Backup**: copy `data/reports.db` (and `.env` — the APP_SECRET in it is needed
  to decrypt stored tokens).
- **Reset**: stop the server, delete `./data/`, restart. You'll re-register repos.

### Rotating APP_SECRET

Stored tokens are encrypted with the old secret. After changing `APP_SECRET`,
each private repo shows "Token cannot be decrypted — re-enter the token" on its
next use; edit each repo and paste the token again. Nothing else is lost.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `npm install` fails on better-sqlite3 | Install build tools (Xcode CLT / build-essential), check `node -v` ≥ 20, then `npm rebuild better-sqlite3` |
| `NODE_MODULE_VERSION` mismatch after a Node upgrade | `npm rebuild better-sqlite3` |
| Port 3001 in use | Set `PORT` in `.env` (proxy and CORS follow automatically) |
| Clone failed: Authentication failed | Check the token type + scope table above; edit the repo's token — the clone retries automatically |
| "No commits in range" | Widen the range — the default branch may be quiet, or activity is on another branch (set the repo's default branch) |
| Reports look like they miss evening commits | They don't — presets use *your* timezone; check the resolved range shown under the date picker |
| Generation fails with a key error | The startup log and the report error both link the fix (aistudio.google.com/apikey) |
| Generation fails with a quota/429 error | Free-tier daily quota hit — wait, or enable billing in AI Studio for higher limits |

## Tests

```sh
npm test   # vitest: crypto, redaction, mutex, stream registry, git parsing fixtures, API contract
```

## Roadmap

v2 direction (committed): daily/weekly **digests** per project — or across all
projects you subscribe to — pushed to where you already work. See [TODOS.md](TODOS.md).
Full design + review history: [docs/design.md](docs/design.md).
