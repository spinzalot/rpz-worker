# RPZ Challenges: project guide

Read this file first in every session. It is the single source of facts for the project; MERGE.md
plans the move into sourdoughrides.com, FEATURES.md lists what's done and what's next, PROMPTS.md
holds ready-to-paste session starters.

## What the app does

RPZ Challenges ("RPZ" = the r/redditPZ Peloton Power Zone community) tracks each rider's progress
through the current 6/9-week **Program** and through library **Challenges** (e.g. Charlotte's PZ
Cleaners, PZ 60Plus), filled in automatically from their Peloton ride history. It finds ride buddies
who still need the same class, runs the Saturday group ride (countdown, RSVPs, Discord links), and
draws a rider's own power, cadence and heart rate over a class's target-zone graph. It is free, a
beta, and is being merged into Sean's sourdoughrides.com for Program 30 (Mon Jan 4, 2027).

## Stack and deploys

- **Front end:** one static page, `spinzalot/redditpz` on GitHub Pages
  (https://spinzalot.github.io/redditpz/). Push to `main` → Pages deploys in ~1 min.
- **Back end:** Cloudflare Worker `rpz-worker` (Hono + Kysely) with D1 database `rpz`, repo
  `spinzalot/rpz-worker`. Push to `main` → Workers Builds runs `npm test`, applies D1 migrations,
  deploys (~2-3 min). URL: https://rpz-worker.spinzalot88.workers.dev/rpz/api
- **Account:** Jim's Cloudflare account `c8caf6165980bd3f85421db160cf5739` (Workers Free plan).
- **Secrets** (Cloudflare dashboard › rpz-worker › Settings › Variables and Secrets, never in files or
  chat): `SESSION_SECRET`, `STRAVA_CLIENT_SECRET`, `DISCORD_CLIENT_SECRET`, `CF_ANALYTICS_TOKEN`
  (Account Analytics: Read), `FEEDBACK_WEBHOOK` (optional Discord webhook). Public ids are `[vars]`
  in wrangler.toml.
- **Check a deploy:** `gh api repos/spinzalot/<repo>/commits/<sha>/check-runs --jq '.check_runs[]|[.name,.conclusion]|@tsv'`

## Repo layout

rpz-worker (this repo):
| Path | What |
|---|---|
| `src/index.ts` | Mounts the API at `/rpz/api`; `/healthz` |
| `src/rpz/api.ts` | All actions: `ACTIONS` allow-list, the `switch`, queries (`meQuery`, `progressQuery`, sync) |
| `src/rpz/db.ts` | Table types (`RpzDatabase`), `qb` (Kysely compiler only), `batch()` = one D1 round trip |
| `src/rpz/match.ts` | CSV parse (`readCsvRides`), class keys, matching (`matchParsed`), `classSpans` |
| `src/rpz/session.ts` / `auth.ts` | `rpz1.` session tokens; Google token check; Discord OAuth |
| `src/rpz/strava.ts` | Strava OAuth, tokens, activity streams |
| `src/rpz/power.ts` | Saved power (last 5 Peloton traces), `/power-on` |
| `src/rpz/usage.ts` | Per-action usage meter, Cloudflare analytics import |
| `src/rpz/feedback.ts` | Beta feedback store/list/delete + Discord webhook |
| `src/rpz/dates.ts` | Count windows, program weeks, America/Chicago |
| `migrations/` | D1 schema and data changes, numbered `NNNN_name.sql` |
| `test/rpz/*.test.ts` | vitest in the Workers runtime; `fixture.ts` seeds a small DB |

redditpz (front end): `index.html` (whole app: HTML, CSS, JS in one file, ~3,600 lines),
`help.html` (Help topics + What's new), `privacy.html`, `tools/peloton-sync.js` (Rides Sync source, run both
as the bookmarklet and as the "Rides Sync" Apple Shortcut: `tools/build-bookmarklet.sh` writes the bookmarklet
into `index.html`, `tools/build-shortcut.sh` writes `tools/rides-sync-shortcut.txt`, the code pasted into the
Shortcut's one "Run JavaScript on Webpage" action), `tools/timer-sync.js`
(timer `#at=` bookmarklet, staging), `strava/` (brand assets), `zones.json`, `notes.json`.
Its own CLAUDE.md holds the Help/Privacy/What's new rules.

## D1 schema (database `rpz`)

| Table | Key | Holds |
|---|---|---|
| `challenges` | `id` (`P29`, `CW-PZ`, `PZ60Plus`) | name, kind (`Program`/`Library`), count window, status, `library_refreshed_on`, `hidden_by_default` |
| `classes` | (`challenge_id`, `peloton_class_id`) | `class_key`, title, instructor, length, type, `air_epoch`, week/slot (programs), retired, `added_on`, seq |
| `type_rules` | `ord` | title-substring → type (PZ, PZE, PZMax…) |
| `riders` | `rider_id` (`google:<sub>` / `discord:<id>`) | Peloton username, visibility, challenge view, `last_sync_on`, `power_save`, `full_owed` |
| `identities` | (`provider`, `subject`) | sign-in methods → `rider_id` |
| `completions` | (`rider_id`, `ridden_at`) | matched rides only: `class_key`, source |
| `manual` | (`rider_id`, `challenge_id`, `peloton_class_id`) | hand marks (gray ✓): program days and library classes |
| `friends` | (`rider_id`, `friend_id`) | one-way friend lists |
| `group_rsvps` | (`event_id`, `rider_id`) | Saturday ride In/Maybe/Out |
| `strava_links` | `rider_id` | Strava tokens (999-athlete capacity) |
| `power_traces` | (`rider_id`, `workout_id`) | last 5 rides' watts/HR/cadence, FTP, title |
| `feedback` | `id` | rider notes |
| `admins`, `admin_riders` | email / rider_id | who is admin |
| `usage_daily`, `usage_riders`, `usage_cf` | day | usage meter + imported Cloudflare totals |

Indexes that matter: `classes_by_key`, `classes_by_added`, `classes_by_air`, `classes_by_week`,
`completions_by_key (class_key, rider_id)`, `riders_by_username`. **class_key** =
`snap30min(air_epoch)|length|lowercased title` (see match.ts).

**Migrations:** add `migrations/NNNN_name.sql`; Workers Builds applies on deploy. Data changes
(adding classes) are migrations too: `INSERT OR IGNORE … WHERE EXISTS (challenge)`, set
`added_on`, bump `library_refreshed_on` (see 0015, 0019). Test SQL on a local sqlite copy first.

## API (`/rpz/api`)

- `GET /power-on?u=<peloton user>` → `{on}`: Rides Sync asks whether to read power (CORS: Peloton).
- `POST /` with `{action, token, …}` → `{ok, data | error, ms}`. Actions must be in `ACTIONS`:
  - Session: `signin`, `link`, `unlink`, `boot` (profile + challenge + progress in one), `me`
  - Progress: `progress`, `buddies`, `sync`, `toggleManual`, `challengeView`, `join`, `settings`
  - Friends: `friendSearch`, `friendAdd`, `friendRemove`
  - Group ride: `groupRide`, `groupRsvp`
  - Graphs: `image` (proxies Sean's PNG), `power`, `recentRides`, `rideTraces`, `stravaConnect`,
    `stravaDisconnect`, `powerSave`, `savePower`, `powerTrace`
  - Feedback: `feedback`; admin: `adminList`, `adminUsage`, `adminCfImport`, `adminFeedback`,
    `adminFeedbackDelete`

## Conventions

- One D1 round trip per request (`batch()`/`run()`); no queries in loops; every list has `LIMIT`.
- Validate input before any DB work; user-facing errors are `throw new UserError('…')`.
- Per-rider responses `Cache-Control: no-store`; no logging on success.
- Measure rows read/written and ms for any query change; Sean's budget is ~3 ms CPU per request.
- Tests: every new action gets a test **through `app.request`** (the real route), not only the handler.
- Front end: plain JS, `$()` = getElementById, `esc()` for every inserted string, `api(action, body)`,
  `toast()`, `showError()`. Mobile first (iPhone Safari). Lavender `#c4b5fd` start button, Discord blurple.
- Every rider-visible change updates help.html (topic + `data-k`) and What's new; data/sharing
  changes update privacy.html (date). Admin-only/test switches don't.
- Commits: redditpz as `spinzalot <spinzalot88@gmail.com>`; end every commit with the
  Co-Authored-By and Claude-Session lines.

## Commands

- Worker install: `npm ci` from Greenflagged (`.npmrc`). Cloud sessions use the **RPZ Challenges** environment,
  which holds the greenflagged.dev token (Default has none: 403).
- Worker: `npm test` (all), `npx vitest run test/rpz/x.test.ts`, `npx tsc --noEmit -p .`,
  `npm run dev` (local), `npm run db:migrate:local`. Deploy = push to `main`.
- Front end: `sh tools/build-bookmarklet.sh` and `sh tools/build-shortcut.sh` after editing
  `tools/peloton-sync.js`; syntax check:
  `node -e "…new Function(script)…"`; browser tests in redditpz: `python3 tests/run_all.py` (all, with a
  summary) or `python3 tests/<name>.py` (Playwright, real index.html on 127.0.0.1:8123, fake back end from
  `tests/dump.json`). Shared set-up is `tests/harness.py` (`FakeApi().on(action, fn)`, `serve()`,
  `app_page()`); a new script starts from the example in tests/README.md and is added to `run_all.py`.
  Cloud sessions: `pip install playwright==<node playwright version> --break-system-packages`, then run
  with `PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers` (no browser download).
- Usage: Settings › Admin › Usage (rows read per rider per day; free plan 5M rows read/day).
- Merge cost figures for routes on Sean's worker: in his `worker/`, `npm run measure:rows -- --rpz [--riders 50,300,1000]
  [--only <text>] [--plan] [--sql "…"]` seeds a throwaway local RPZ_DB per rider count and prints rows read/written and
  plans for every RPZ route (scenarios in `scripts/lib/measure-rpz.ts`, pinned by `test/measure-rpz.test.ts`; ~30 s).
  Draft SQL before a route exists: `node scripts/measure-rpz-db.mjs --worker <Sean's worker dir> --riders N --rides R
  [--plan]` (this repo; also prints the buddies snapshot size; needs `npm ci` in Sean's worker first).
- Port check: `node --experimental-strip-types scripts/compare-match-port.ts <Sean's worker dir> [files]` compares this
  repo's match.ts/dates.ts with the merged copies on random input (exit 1 on any difference). Rerun after editing either.

## Gotchas and decisions

- **New action not in `ACTIONS` → "Unknown request."** (bit us on feedback).
- **Never sort with SQL ORDER BY on completions by rider**: it walks the whole history; sort in JS.
- **iPhone:** links to members.onepeloton.com open the Peloton app; full sync uses "Copy the link".
- **Full sync only when needed:** `addedAirFrom` per challenge + `riders.full_owed`; hidden
  challenges never ask; one full sync clears all.
- **Ordinary sync ≤150 rides reads only nearby classes** (`classes_by_air`); bigger = full read.
- **Peloton API is unofficial**: retries 5xx/429, rescue paging around broken workouts.
- **Peloton's `performance_graph?every_n=5` is not a 5 s average** (one 45-min ride: 258 W / 696 kJ vs Peloton's
  246 W / 663 kJ). Rides Sync (v6, Dec 7) reads `every_n=1` and averages each 5 s block itself (second t goes in
  reading floor((t-1)/5)); totals match Peloton within 1 kJ. `power_traces` stays step 5, ≤5 rows per rider.
- **Shortcuts' "Run JavaScript on Webpage" stops a script within a few seconds** unless it calls `completion()`.
  peloton-sync.js calls `completion()` at once when it exists (the Shortcut), then keeps working in the page like
  the bookmarklet. Keep that when changing it.
- **Any change to peloton-sync.js:** rebuild the bookmarklet (`build-bookmarklet.sh`) AND the Shortcut
  (`build-shortcut.sh`), re-share the Shortcut from the Shortcuts app and put its new iCloud link in index.html
  (Sync panel) and help.html. When riders must update, bump `VERSION` in peloton-sync.js and
  `RIDES_SYNC_VERSION` in index.html together (older bookmarks/Shortcuts then get the update message). Current:
  v6, link https://www.icloud.com/shortcuts/f3467bc52443478ab53b21f7deb5d3b0 (shown on iPhone/iPad only).
- **Strava**: Strava approved 999 athletes (Dec 8, 2026); Connect is open to every rider (no gate in worker or UI).
  App rate limits (shared by all riders): overall 600 / 15 min, 6,000 / day; reads (GETs) 300 / 15 min, 3,000 / day.
  Cost in reads: Graph ⚡ from a class = 2 (activity search + streams); Recent rides = 1 per page of 10, graphing one = 1;
  Connect = 1. Token refreshes and deauthorize are POSTs (overall only). Saved Peloton power is used first and costs none;
  the page caches each graph for the session. A 429 shows "Strava is busy… try again in 15 minutes".
- **Max HR** comes from Peloton via `&mhr=` (device-only); field names `customized_max_heart_rate` /
  `default_max_heart_rate` not yet confirmed live.
- **Hand marks (gray ✓):** one `toggleManual` for both kinds. Programs: long-press a grid day (`toggleManual(week, slot)`).
  Library: the circle before each class in a list, or long-press its title (`toggleManualClass(id)`); both go through
  `setManual()` (optimistic, celebrates, rolls back). Ride-matched (green) classes can't be marked. Other riders'
  marks reach buddies through the 5-minute shared cache, like their rides.
- **Programs vs Challenges:** 6/9-week ones are "Programs", library ones "Challenges" (admins care).
- **No passwords, ever**; Jim's email stays private; Reddit sign-in deferred (approval unlikely).
- **Sean's code**: don't share outside his repo without asking; his AGENTS.md rules apply to MRs.
- **Sean's repo** is private: never write its address or owner in this public repo. Cloud sessions find where it
  is and how to reach it (GitLab API, not git) in the RPZ Challenges environment's description (get_environment). Work only
  in its `worker/`; its CI is Cloudflare Workers Builds (`check` + `test:all` on every branch push), and branch builds report
  to GitLab again (status "Workers Builds: staging", seen Dec 9 on !57); merges to `main` (the staging deploy and
  migrations) still show no status, so check a deploy on staging itself. Before pushing, download its `worker/`, run `npm ci` (Greenflagged), `npm run check` and
  `npm run test:all`, and push with the commits API only after they pass.
- **MR text and commits for Sean's repo (his !55 review):** no Claude session link (Co-Authored-By only); findings
  first, short bullets; every claim that a test pins something is checked by breaking that thing and seeing the
  test fail; only figures he can rerun from his repo (`measure:rows`, or a script shown in the MR).
- **Merged rider API (phase 2a, Sean's worker):** one route per action under `/rpz/api` in `src/rpz/rider-api.ts`
  (cookie session; plain JSON with `{error}` + status, not our `{ok,data}`). A sync takes at most 500 rides, so a
  full sync goes in parts and only the last part records it. Response shapes: MERGE.md "Phase 2a as built".
- **Merged buddies (phase 2b, Sean's worker, `src/rpz/buddies.ts`):** `buddies_snapshot` holds per challenge the
  classes and each sharing rider's done list; each write rewrites only the writer's entry in D1, the whole row is
  rebuilt only when missing or stale. **A migration there that adds, retires or changes a challenge's classes deletes
  that challenge's `buddies_snapshot` row.** The buddies view sends done lists; the page drops the viewer's own done
  classes. Friend search matches the start of a name; RSVP names follow visibility. Shapes: MERGE.md "Phase 2b as built".
- **Free plan limits**: 100k requests/day, 10 ms CPU/request, D1 5M reads / 100k writes per day.

## Session rules

1. Read this file first (and MERGE.md for merge work, FEATURES.md for what's next).
2. One feature per session. If something else comes up, add it to FEATURES.md instead.
3. Plan briefly before code; show only changed code, not whole files.
4. Run the tests that cover the change; check the deploy.
5. At the end: update this file (facts only), FEATURES.md (and MERGE.md), commit, push.
