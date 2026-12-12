# RPZ Challenges: project guide

<!-- Loaded automatically in every session: keep under 5 KB. Only rules that apply to every task belong here;
     everything else goes where "End of session" says. -->

@ACTIVE_WORK.md

Today's work: ACTIVE_WORK.md (imported above). This file: what the project is, where to read next, the rules
for every task.

## What the project is

RPZ Challenges ("RPZ" = the r/redditPZ Peloton Power Zone community) tracks each rider's progress through the
current 6/9-week **Program** and library **Challenges** (e.g. Charlotte's PZ Cleaners, PZ 60Plus), filled in from their Peloton rides; finds ride buddies who
still need the same class; runs the Saturday group ride; and draws a rider's power, cadence and heart rate over a
class's target-zone graph. It is free. Two tracks:
- **Beta** (this repo + redditpz): live, frozen from Dec 11 (fixes only), read-only from Dec 20, then retired.
- **Merge** into Sean's sourdoughrides.com: riders move Dec 20; Program 30 starts there Mon Jan 4, 2027.

## Systems at a glance

- **Front end:** `spinzalot/redditpz`, one static page on GitHub Pages. **Back end:** `spinzalot/rpz-worker`,
  Cloudflare Worker (Hono + Kysely) with D1 `rpz`. Push to `main` deploys either.
- **Target:** Sean's worker (`src/rpz/`, rider database `RPZ_DB`); his repo is private (see the rules below).

## Where to read next

| Task touches… | Read |
|---|---|
| What's current, blockers | ACTIVE_WORK.md (already loaded) |
| Choosing or planning work | FEATURES.md |
| Sean's repo, any merge MR, the data move | MERGE.md, then the docs/target/ sections its reading map names |
| Beta worker: schema, API, sync, matching, Synced from Peloton, power | docs/beta/ARCHITECTURE.md (by section) |
| Deploys, secrets, Rides Sync release and Shortcut link, limits | docs/beta/OPERATIONS.md |
| "Why did we decide X?" | docs/DECISIONS.md (grep) |
| Old MRs, commit ids, what was done when | docs/HISTORY.md, `merge/`, docs/PROMPTS_ARCHIVE.md (grep) |
| Front end (index.html, help.html, tests) | redditpz/CLAUDE.md (loaded when redditpz is attached) |
| RPZ Planner (program designer) back end, its refresh | docs/planner/PLANNER.md |

PROMPTS.md holds Jim's session starters; edit it, don't read it for context.

## Rules for every task

- One D1 round trip per request (`batch()`/`run()`); no queries in loops; every list has `LIMIT`.
- Validate input before any DB work; user-facing errors are `throw new UserError('…')`.
- Per-rider responses `Cache-Control: no-store`; no logging on success.
- Measure rows read/written and ms for any query change; Sean's budget is ~3 ms CPU per request.
- Tests: every new action gets a test **through `app.request`** (the real route).
- **New action not in `ACTIONS` → "Unknown request."**.
- **Never sort with SQL ORDER BY on completions by rider**: it walks the whole history; sort in JS.
- **Free plan limits**: 100k requests/day, 10 ms CPU/request, D1 5M reads / 100k writes per day.
- **Changing `tools/peloton-sync.js`?** Follow docs/beta/OPERATIONS.md "Releasing Rides Sync" (two builds, a
  re-shared Shortcut, its link in two files).
- **Programs vs Challenges:** 6/9-week ones are "Programs", library ones "Challenges" (admins care).
- **No passwords, ever**; Jim's email stays private; Reddit sign-in deferred (approval unlikely).
- **Sean's code**: don't share outside his repo without asking; his AGENTS.md rules apply to MRs.
- **Sean's repo** is private: never write its address or owner in these public repos. Cloud sessions find it in
  the RPZ Challenges environment's description (get_environment); how to work there: MERGE.md.
- Rider-visible changes update Help and What's new; data/sharing changes update Privacy (redditpz/CLAUDE.md).

## Everyday commands

- Worker install: `npm ci` from Greenflagged (`.npmrc`). Cloud sessions use the **RPZ Challenges** environment,
  which holds the greenflagged.dev token (Default has none: 403).
- Worker: `npm test`, `npx tsc --noEmit -p .`. Deploy = push to `main`. More: docs/beta/OPERATIONS.md.

## End of session

1. One feature per session; anything else that comes up goes to FEATURES.md.
2. Plan briefly before code; show only changed code.
3. Run the tests covering the change; check the deploy.
4. Update the docs, each fact in its one home, then commit and push:
   - status, next step, waiting on, open questions → ACTIVE_WORK.md (first; keep it under 3 KB)
   - new or finished feature → FEATURES.md (+ docs/HISTORY.md) · merge progress → MERGE.md
   - built on Sean's side → docs/target/ (ROUTES, DATA or COSTS) · a decision and its reason → docs/DECISIONS.md
   - beta behaviour, schema, API → docs/beta/ARCHITECTURE.md · procedure, version, link → docs/beta/OPERATIONS.md
   - this file changes only when a rule applies to every task.
5. Commits: redditpz as `spinzalot <spinzalot88@gmail.com>`; end every commit with the Co-Authored-By and
   Claude-Session lines (MRs in Sean's repo: Co-Authored-By only, see MERGE.md).
6. MR or blocker changed → refresh the merge board (MERGE.md).
