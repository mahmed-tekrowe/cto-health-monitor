# Cadence

**Know your team's rhythm.**

Cadence turns raw git history into interpreted health reports for a CTO supervising
multiple projects. Register
repos once (tokens encrypted at rest), then generate interpreted health reports —
what the team worked on, risk signals, and the one thing to look into next —
streamed live as the AI writes them.

Layered analysis keeps it fast and cheap: commit messages first; code diffs only
when commit messages are too vague to trust. Powered by Google Gemini —
**free to run** on the default model.

> **Security note:** this tool stores access tokens for your repos and runs with
> no authentication. It binds to `127.0.0.1` only — **never expose it to the
> internet** (no tunnels, no `--host`, no port forwarding) without adding auth.

---

# Part 1 — User guide: starting the server

## 1.1 Prerequisites

| Requirement | Notes |
|---|---|
| **Node.js ≥ 20** | `node -v` to check; `.nvmrc` is included so `nvm use` picks the right version. `better-sqlite3` is a native module — macOS needs Xcode Command Line Tools, Linux needs `build-essential` + `python3` |
| **git** | Must be on your PATH (the analyzer shells out to it) |
| **Gemini API key** | Free, no card needed — create at <https://aistudio.google.com/apikey> |

## 1.2 Install (one time)

```sh
git clone https://github.com/mahmed-tekrowe/cadence
cd cadence
npm install          # installs server + client dependencies in one go
cp .env.example .env
```

Now fill in the two required values in `.env`:

```sh
openssl rand -hex 32   # copy the output → paste as APP_SECRET in .env
```

and paste your Gemini key as `GEMINI_API_KEY`. Everything else in `.env` has
working defaults. The server checks your `.env` at startup and tells you exactly
what's missing and how to fix it.

## 1.3 Start the app

**Development mode** (what most people want — hot reload):

```sh
npm run dev
```

This starts two processes: the API on port 3001 and the web app on port 5173.
**Open <http://localhost:5173>** in your browser. (If you land on 3001 by
mistake, it shows a message pointing you to 5173.)

**Production mode** (single process, no hot reload):

```sh
npm run build   # builds the web app into dist/ (one time, and after each update)
npm start       # serves app + API together on http://127.0.0.1:3001
```

In production mode you browse to **<http://localhost:3001>** instead.

## 1.4 Stop the app

Press **Ctrl+C** in the terminal where it's running. If you lost that terminal:

```sh
pkill -f "node src/server.js"; pkill -f vite
```

Your data is safe across restarts — repos and reports live in `./data/`
(SQLite). A report that was generating during a stop is marked failed; just
regenerate it.

## 1.5 Update to a newer version

```sh
git pull
npm install     # in case dependencies changed
npm run build   # production mode only
```

---

# Part 2 — User guide: using the app

## 2.1 Your first report in ~60 seconds (no tokens needed)

1. Open <http://localhost:5173> → you'll see an empty dashboard → click
   **Register your first repo**
2. Provider: **Local path (no token needed)** — enter the absolute path of any
   git repo already on your machine (this checkout itself works)
3. Click **Register** — local repos are ready instantly
4. Go to **Reports** (top nav), pick your repo in the dropdown, keep the
   **This Week** preset, click **Generate report**
5. Watch it work: a progress stepper (fetch → analyze → maybe read diffs),
   then the report streams in live as the AI writes it

## 2.2 Registering remote repos (GitHub / GitLab / Bitbucket)

**Repos → Register repo**, provider GitHub/GitLab/Bitbucket, paste the
**https** clone URL (e.g. `https://github.com/org/repo.git`). Public repos
need no token. For **private repos**, create a read-only token:

| Provider | What to create | Required scope |
|---|---|---|
| GitHub | Fine-grained PAT (Settings → Developer settings) | **Contents: Read** on the repo |
| GitHub (classic) | Classic PAT | `repo` scope |
| GitLab | Project access token or PAT | `read_repository` |
| Bitbucket | **Repository Access Token** | Repository: Read. ⚠ App Passwords will NOT work |

Tips:
- Set the optional **token expiry date** — the UI shows an amber warning before
  the token dies, instead of you discovering it via failed fetches.
- After you click Register, the repo row shows **cloning…** and resolves to
  **ready** (or a clone error with the reason) in place — no need to refresh.
- If a clone fails (typo'd token, wrong scope), click **edit token** on the
  row, fix it, save — **the clone retries automatically**.
- Set **Default branch** if the repo's main line isn't `main`.

Your tokens are AES-256-GCM encrypted at rest, never shown again after saving,
never written to git config, and scrubbed from every error message.

## 2.3 Generating a report

On the **Reports** dashboard:

1. **Pick a repo** (repos still cloning or in error are listed but disabled)
2. **Pick a timeframe** — presets (Today / This Week / This Month) or custom
   dates. Boundaries use *your* timezone; the resolved range is shown under the
   picker so there's no ambiguity.
3. Click **Generate report** — you're taken straight to the live report page.

What happens under the hood: the repo is fetched, commits in range are
collected (newest 100 if there are more — the report says so), commit messages
are classified, and if more than 20% are vague ("wip", "minor fixes"), the
analyzer escalates to reading the actual code diffs. You see each step in the
progress stepper, including "reading diffs" when escalation happens.

## 2.4 Reading a report

Reports follow a fixed anatomy, top to bottom:

1. **Header** — repo name + analysis depth badge (`commits` = messages were
   clear, `diff` = code was read)
2. **Coverage notice** (only when applicable) — e.g. "analyzed 100 of 342
   commits". The tool never silently pretends partial data is complete.
3. **Overview** — 2–3 sentences on what the team actually worked on
4. **Risk signals** — concrete things worth a look: churn hotspots, vague
   commit practices, low test activity, single-contributor concentration
5. **Next focus** — the single most useful action for you this week
6. **Contributor breakdown** — each person's *theme* of work (deliberately not
   a productivity ranking)
7. **Footer** — date range, commits analyzed, generation time

You can refresh the page mid-generation — it picks up exactly where it was.

## 2.5 Report history

The dashboard lists every report, newest first: status, theme, range, with a
repo filter and Load more paging. Click any row to reopen the full report.
Failed reports show the failure reason right on the row.

## 2.6 Managing repos

On **Repos**: each row shows status, report count, last report, and last fetch.
- **Edit** — rename, change description/branch/expiry, and manage the token:
  "Token configured ✓" with explicit **Replace** / **Remove** actions. Saving
  without touching the token keeps it — you can never wipe a credential by accident.
- **Delete** — removes the repo and its reports. For **local** repos your
  directory is untouched (the confirm dialog says so); for remote repos the
  server's internal clone is removed.

## 2.7 When something goes wrong

Every error tells you what happened, why, and how to fix it. The common ones:

| You see | What it means | What to do |
|---|---|---|
| "No commits on main between …" | The range is quiet, or activity is on another branch | Widen the range, or set the repo's default branch |
| "Gemini is temporarily overloaded (503)…" | Free-tier peak congestion; the app already retried 3× | Hit **Retry** in a minute, or set `GEMINI_MODEL=gemini-2.5-flash-lite` in `.env` |
| "Gemini rate limit or free-tier quota hit…" | Daily/minute free quota reached | Wait, or enable billing in AI Studio |
| "Clone failed: … check the token scopes" | Bad URL or under-scoped token | Fix via **edit token** — clone auto-retries |
| "Token cannot be decrypted — APP_SECRET changed?" | You rotated APP_SECRET | Re-enter the token on each private repo (one time) |
| A failed report still shows text | That's intentional | Whatever streamed before the failure is kept and saved |

If a report fails, **Retry (new report)** regenerates with the same settings —
each retry is a fresh report so your history stays honest.

---

# Reference

## Configuration

Everything lives in `.env` — see [.env.example](.env.example) for per-variable docs.

- `GEMINI_API_KEY` — required. Free at <https://aistudio.google.com/apikey>.
- `GEMINI_MODEL` — default `gemini-2.5-flash` (free tier, ~1,500 requests/day).
  Moving to paid later is just `GEMINI_MODEL=gemini-2.5-pro` here — no code change.
- `APP_SECRET` — required, ≥32 chars (`openssl rand -hex 32`). Encrypts repo tokens.
- `PORT` — API port (default 3001); the dev proxy and CORS follow it automatically.
- `DB_PATH` / `DATA_DIR` — where SQLite + clones live; relative paths resolve
  against the project root. Startup logs print the resolved absolute paths.
- `ALLOWED_BASE_PATH` — local-provider repos must live under this directory
  (default: your home dir). The error message tells you when to set it.

## Data, backup, reset

- Everything is under `./data/`: `reports.db` (repos, reports, encryption salt)
  and `repos/` (server-managed clones).
- **Backup:** copy `data/reports.db` and `.env` (APP_SECRET decrypts the tokens).
- **Reset:** stop the app, delete `./data/`, restart, re-register repos.

## Troubleshooting (setup)

| Symptom | Fix |
|---|---|
| `npm install` fails on better-sqlite3 | Install build tools (Xcode CLT / build-essential), check `node -v` ≥ 20, then `npm rebuild better-sqlite3` |
| `NODE_MODULE_VERSION` mismatch after a Node upgrade | `npm rebuild better-sqlite3` |
| Port 3001 in use | Set `PORT` in `.env` |
| "Cannot GET /" on 3001 | You're in dev mode — open 5173; or run `npm run build` for production mode |
| Server won't start | Read the startup message — it names the missing `.env` value and the fix |

## Tests

```sh
npm test   # vitest: crypto, redaction, mutex, stream registry, git parsing, API contract
```

## Roadmap

v2 direction (committed): daily/weekly **digests** per project — or across all
projects you subscribe to — pushed to where you already work. See [TODOS.md](TODOS.md).
Full design + review history: [docs/design.md](docs/design.md).
