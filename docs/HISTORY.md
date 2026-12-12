# History

What happened, and when: features shipped in the beta, the merge timeline MR by MR, designs and measurements that
were later replaced, and where the project came from.

**Search, don't read whole** (grep an MR number, commit id, date or feature name).
**Not current:** replaced statements appear here on purpose. Today's rules live in CLAUDE.md,
docs/beta/ARCHITECTURE.md, docs/target/ and MERGE.md; reasons in docs/DECISIONS.md.
Text moved here word for word keeps its old references: "above", "below" and "in MERGE.md" point to the
old MERGE.md, whose parts now live in docs/target/SOURDOUGH.md, docs/DECISIONS.md and here.
Other history: MR texts in `merge/`, finished session prompts in docs/PROMPTS_ARCHIVE.md.
Each week, ACTIVE_WORK.md's "Done this week" lines move to "Shipped in the beta" or "Merge timeline" here.

## Shipped in the beta

As of Dec 10, 2026 (moved from FEATURES.md "Done"; how each feature behaves is in docs/beta/ARCHITECTURE.md).

- Progress for Programs (calendar grid, weeks, zones toggle) and library Challenges; hide/show challenges
- Sync: Peloton CSV file, iOS Shortcut, **Rides Sync** bookmarklet (retries, rescue paging, `&v=` version check)
- Smart full sync: only for shown challenges with older added classes (`addedAirFrom`, `full_owed`)
- Efficient sync/progress/profile reads (indexes 0016/0017; ordinary sync ~100 rows)
- Hand marks (long-press a program day) with the same check marks and celebrations
- Hand marks for library Challenges (#2): tap the circle before a class in the list (or long-press its title); counts, tiles, celebrations, buddies (Dec 6)
- Celebrations (confetti/fireworks, 🎉 setting)
- Ride buddies and friends (search, add, visibility)
- **Merge phase 2b** on sourdoughrides.com (Dec 9): buddies, friends (username picker), group ride; !56 and !57 merged
- Saturday group ride: countdown, In/Maybe/Out, lavender Start → class timer, confetti, #ride-chatter, `?ridedemo=N`
- Graph ⚡: power over target zones, HR/RPM strips, FTP, copy/share; Strava (10 seats) and **Saved power** (last 5 Peloton rides)
- **Rides Sync Shortcut** (iOS, Dec 7): the same peloton-sync.js as an Apple Shortcut ("Run JavaScript on Webpage";
  `completion()` first), offered on iPhone/iPad in the Sync panel and Help
- **Rides Sync v6** (Dec 7): saved power is true 5 s averages (reads Peloton's 1 s graph; its every_n=5 ran ~5% high);
  the first v6 sync resends the newest 5 and replaces the old rows; saved-ride graphs show average RPM/HR
- Settings › Graphs (Peloton ✓ · Strava pending), one-line saved-rides summary
- HR zones: Max HR from Peloton (`&mhr=`), red-box nudge when empty
- Recent rides (saved Peloton rides + Strava)
- Settings › Progress page (Dec 8): hide the Saturday ride card and/or the 📈 Recent rides button, both on by
  default, kept per device (localStorage `rpzShowRide`/`rpzShowRecent`); a hidden card isn't fetched, a `?ride=` link
  still opens it
- Sign-in with Discord or Google, link/unlink methods
- Admin: lists (Strava/Discord/Google/joined), Usage + Cloudflare import, Feedback list with delete
- 💬 Beta feedback (Settings), pinged to Jim's private Discord server (`FEEDBACK_WEBHOOK`, set Dec 5)
- Help (topics, search keywords, What's new), Privacy (no passwords, saved power, max HR, feedback)
- Program page UI agreed with Sean (Dec 5): Option B, split view, top bar on program pages; answers in MERGE.md
- Programs and Challenges split; class additions via migrations (CW-PZ, PZ60Plus)
- Merge phase 1: rider tables in Sean's RPZ_DB (MR !53, merged Dec 7; his review changes in MERGE.md)
- Merge phase 2a built (Dec 7): profile, progress, sync (full sync in 500-ride parts), hand marks, saved power and
  `/power-on` on Sean's worker; MR !54 opened Dec 7
- RPZ rows-read scenarios (`npm run measure:rows -- --rpz` on Sean's worker): MR !55 merged Dec 8 (2d6cf035), with Sean's fixes
- **Synced from Peloton (#15, beta)** (Dec 9-10): Rides Sync v7 sends the Peloton user id (`&pid=`); the first matching
  sync stores it (migration 0022), renames follow the id, a newer sync takes a shared id from the other account
  (Sean, Dec 10), `/power-on` by id; blue check "Synced from this Peloton account" in friends, friend search, buddies,
  group ride; Settings › Account shows the status (worker `verify.test.ts`, browser `tests/verified.py`)
- Browser tests in `redditpz/tests/` share one helper (`harness.py`); `run_all.py` runs all eight (Dec 9: `verified`)

## Merge timeline

Moved from MERGE.md "Phases". The facts later phases build on (Sean's review changes, "as built", figures) are in
docs/target/SOURDOUGH.md; current phase status is in MERGE.md.

### Phase 1: schema (MR !53)
- [x] Agree table names/keys with Sean (table mapping above; Dec 6)
- [x] Write migrations for rider tables + indexes (merged Dec 7 as `migrations-rpz/0003_challenges.sql`,
      `0004_riders.sql`, after Sean's `0002_account_roles.sql`; our table names kept, `rider_id` → `account_id`)
- [x] Cost arithmetic for the MR (`merge/mr-01-rider-tables.md`, from `scripts/measure-rpz-db.mjs`)
- [x] MR !53 merged Dec 7, with Sean's review changes (below). Tables, columns, foreign keys and indexes
      as designed (checked Dec 7 against `main`; his drift check passes).

### Phase 2: worker API (MRs !54, !55, !56, !57)
- [x] Decide route style: one route per action, cookie session (Dec 6)
- [x] Split into three MRs (Jim, Dec 7; prompts in PROMPTS.md):
- [x] 2a: profile, join, settings, challenge view, progress, sync (full sync in 500-ride parts), hand marks,
      Peloton saved power, `/power-on`. Branch `claude/rider-routes-2a` pushed Dec 7 (one commit, `check` and
      `test:all` pass locally on the identical tree); MR text in `merge/mr-02a-rider-routes.md`; **MR !54 opened Dec 7**; Sean approved with suggestions Dec 8 and pushed fixes himself (c3d5c4d, 87c7652); **merged Dec 8
      (bdb1e4de)**, **live on staging** (checked Dec 8: `GET /rpz/api/power-on?u=test` answers `{"on":false}`, so the
      route, the `RPZ_SIGNIN` flag and RPZ_DB's rider tables are there; no build status reaches GitLab, so check
      staging itself or Cloudflare's Deployments page). Decisions below.
- [x] 2a follow-up: RPZ scenarios in Sean's `npm run measure:rows` (`-- --rpz [--riders 50,300,1000]`): a throwaway
      local RPZ_DB per rider count, seeded (`seedRpz`), every 2a route measured from its own query functions, pinned
      to the routes by `test/measure-rpz.test.ts`. Branch `claude/rpz-measure-rows` pushed Dec 8 (cf9e0a01, one commit
      on bdb1e4de; `check` and `test:all` pass locally on the identical tree); MR text in
      `merge/mr-02a1-rpz-measure-rows.md`; **MR !55 opened Dec 8, merged Dec 8 (2d6cf035)**. Sean's review (blocking: the
      pool test didn't pin the sync's 150-ride / 40-range rule, as the docs claimed) he fixed himself in a1acd21e:
      the rule is `syncSpans` in `match.ts`, used by the route and the scenarios; scenario names say which rider
      (12 of 22 run as the 1,000-ride rider); README run time ~75 s; MR text without the Claude session link (his
      preference for MR descriptions). Its Cloudflare preview build of cf9e0a0 showed Failed (as 2a's 08baeb36 did).
      2b (`claude/rider-routes-2b`, on cf9e0a01) must move onto main and adopt this before its MR opens. Findings below.
- [x] 2b built Dec 8: buddies (entry update, not full rebuild), friends, group ride. First built on !55's cf9e0a01
      (`claude/rider-routes-2b`, a863ed71); moved onto main as **`claude/rider-routes-2b-main` (d89aaaf6, one commit on
      2d6cf035)**, adopting a1acd21e (`syncSpans`, scenario names give their rider). `check` and `test:all` pass
      locally on the identical tree (1,683 pool, 163 Node tests). MR text in `merge/mr-02b-buddies-friends-group-ride.md`,
      rewritten to Sean's !55 preferences (findings first, short bullets, no session link, each "a test pins X" checked
      by breaking X); **MR !56 opened Dec 8** (Cloudflare preview build of d89aaaf: succeeded; GitLab pipeline success; mergeable). Jim's pre-MR answers (Dec 8): ship with the view's CPU
      as is and revisit at 400 riders sharing one challenge (bit sets or a cached view); the MR asks Sean first to
      confirm entry updates over his Dec 6 rebuild-on-write plan; the old `claude/rider-routes-2b` branch is deleted;
      the cost section asks Sean for today's baseline figures. Decisions and figures below.
- [x] **!56 merged Dec 9** (02:46 UTC, as cb362faf) with Sean's own fixes (c208eaf7: dead session 401, prototype keys,
      rebuild stampede, Nobody no-op writes, retired twins, count window, friends list order). He filed the rest as
      issues: #58 friend adds trust an unverified username (owner decides), #59 snapshot size guard, #60 RSVP retention.
- [x] Follow-ups (!57, merged Dec 9 as 9008c0f7): what they added and Sean's fixes (c18459e6) are in
      docs/target/SOURDOUGH.md "Phase 2b follow-ups as built".

### MRs A and B (!59, !60)
- [x] **2c-2 Synced from Peloton (MR A, Dec 10):** built on `claude/rpz-synced-from-peloton` (**d2aad440**, one
      commit on 9008c0f7); `check` and `test:all` pass locally on the identical tree (1,720 pool, 163 Node tests; the
      pushed tree downloaded and diffed: identical). MR text in `merge/mr-2c2-synced-from-peloton.md`. **MR !59 opened
      Dec 10** (Jim's go); **Sean merged it Dec 10, 05:11 UTC.** Every rule was broken once and a test failed (41 breaks). As built, below.
- [x] **2c Strava Connect (MR B, Dec 11):** built on `claude/rpz-strava` (**4c100b3b** + **1938ddcc**, comments and
      README only: Strava's limit is 999; on 37c53812, !59's merge); `check` and `test:all` pass locally on the
      identical tree (1,756 pool, 163 Node tests; the pushed tree downloaded and diffed: identical). MR text in
      `merge/mr-2c-strava.md`. **MR !60 opened Dec 11** (Jim's go). 27 rules broken once each, every one caught (two tests fixed on the way). As built, below. Admin views and
      feedback moved to D; the port checklist is below.
- [x] **!60 review and merge (Dec 11):** Sean reviewed 1938ddcc with `/review-mr` (Dec 11, 00:51 UTC): approve with
      fixes, nothing blocking; sealing, the cap guard, the refresh compare-and-swap and `/delete`'s order held under
      his mutation checks. He fixed the refusal mapping himself in **1a24774a** (only Strava's athlete limit is
      `strava-full`; a refused refresh or an unopenable token answers 409; a failed callback write revokes; disconnect
      503s before the unlink when Strava isn't set up; power prefers an activity with power; README cost and date
      corrected; 70 test lines) and **merged it Dec 11, 01:15 UTC as 40a1d971**. The rest went to **issue #61**
      (state binding, per-account throttle, revoke in waitUntil, non-unique athlete id, small items). Lessons:
      `/mr-ready` (docs/DECISIONS.md, Dec 11).

### MR C1 (front end, part 1)
- [x] **C1 built (Dec 11):** on `claude/rpz-c1-front-end-core` (**b4ed7bfb**, on 40a1d971, !60's merge); `check` and
      `test:all` pass locally on the identical tree (1,774 pool, 168 Node tests; the pushed tree downloaded and diffed:
      identical). MR text in `merge/mr-c1-front-end-core.md`; **MR !61 opened Dec 11**
      (Jim's go). `/mr-ready` found: "never synced" read from the newest matched ride; the whole-history ask for riders
      between programs (beta behaviour); the handoff dropped before the sync went through; a crafted link could tie
      a not-yet-synced account to another Peloton id (now a one-tap question); signed-out Settings closed; the
      result card unstyled on /programs. Every `if` in rpz.js broken once: 141 of 141 caught (the first pass's 5 misses: a `/me`-failure bug, two untested paths, a stub flaw). As built: docs/target/ROUTES.md "MR C1 as built".
- [x] **!61 re-review (Dec 11):** 2 blockers (Stop syncing dropped the id, so a rider who kept their old name was
      refused every later sync; the page refused the take-back before the server could decide). Sean fixed both in
      **f61948ab** (forget keeps `lost_peloton_user_id`; profile carries `lostPelotonUserId`). C2 merges onto it
      with only the `RPZ_JS_VERSION` conflict.

### MR C2 (front end, part 2)
- [x] **C2 built (Dec 11):** on `claude/rpz-c2-progress-pages`, three commits on !61's 79ea945d: **caa71e0c** (the 6
      non-blocking !61 findings), **8de37afa** (0006 `site_program`, `GET /profile?program=`), **337abf6f** (pages,
      review fixes, docs). `check` and `test:all` pass (1,813 pool, 168 Node tests); pushed tree diffed: identical.
      `/code-review high` found 9 (3 important), all fixed with tests; breaks 81 of 81 caught. Checked in Chromium as
      iPhone, iPhone sideways, Pixel and desktop. MR text and MR wait on Jim's go. As built: docs/target/ROUTES.md
      "MR C2 as built".
- [x] **C2 rebased (Dec 12)** onto main after !61's merge (dd4f3a45): **876f4f53**, **15908df2**, **412dbafa**,
      and **d714af2d** (both !61 reviews' remaining suggestions: sign-out error, Stop syncing retries a kept
      handoff, Delete clears this browser's `rpz*` keys, "iPhone", no Dec 20, Help/Privacy/README lines,
      `sync-limits.ts`). Only conflict: `RPZ_JS_VERSION`. Then **415a86e9** (`measure:rows --rpz` scenarios for
      `/challenges` and `/challenges/:id`) and **87f98d4f** (tests: a failed hand mark, no connection for progress),
      for the MR template's cost and failure sections. Breaks 90 of 90. MR text rewritten to Sean's template
      (What and why, Cost, Core site, Checks; findings and review table added): `merge/mr-c2-progress-pages.md`;
      **MR !63 opened Dec 12** (Jim's go).

### Moving 2b onto main (Dec 8): what the move found
- **Move onto main (Dec 8) found:** the figures are unchanged; settings and hand marks were always measured as the
  1,000-ride rider (the old text said 300); join under a taken name is 957; the friend search's `q.length < 2`
  check was redundant (`USERNAME_RE` needs 2+) and is gone; one scenario-name lookup in `measure-rpz.test.ts`
  followed the renames. Rebuilding the whole row on every write would be up to ≈ 37B rows a month (803k a write),
  not the ≈ 9B (36%) the draft quoted from !53's 177k.

## Replaced designs and measurements

### Buddies snapshot, Sean's Dec 6 plan (replaced Dec 8)
Replaced by: docs/target/SOURDOUGH.md "Buddies snapshot as built" (each write updates only the writer's entry);
the choice is in docs/DECISIONS.md (Dec 8).

- `buddies_snapshot` row per challenge holds the shared "who still needs which class" result as JSON
  with `built_at`. A buddies view reads that row + the viewer's own rows in one batch. No Cache API.
- **Rebuild on write, not on read**: sync, manual mark on/off, join/leave, account delete, buddy
  opt-out (opted-out riders are left out of the snapshot), once at the end of a chunked full sync, and
  for each challenge a sync touches.
- MR shows rows read per rebuild and snapshot size (D1 row ≤ 2 MB).
- **Measured (Dec 6, phase 1 MR):** a full rebuild of a 250-class challenge reads 4.2k rows at 17 riders,
  54k at 300, 177k at 1,000 (every sharing rider's rides of its classes); the row is 16 KB, 122 KB, 386 KB.
  At today's 2.6 snapshot writes per active rider-day (sync + hand marks), D1 reads per month:

  | Riders (active/day) | Full rebuild per write | Update only the writer's entry (≈ 800 rows) |
  |---|---|---|
  | 17 (10) | 8M, 0.03% of 25B | 5M, 0.02% |
  | 300 (176) | 878M, 3.5% | 101M, 0.4% |
  | 1,000 (588) | **9.0B, 36%** | 413M, 1.7% |

  The phase 1 MR states the 36% vs 1.7% in one line; the choice is the buddies MR's.
- **Ideas for the buddies MR** (not decided):
  - Update one entry in one statement (`json_set` on an object keyed by account): no read-modify-write race.
    Full rebuild only when classes or a rider's visibility change.
  - Make updates nearly free on the server: sync already reads the rider's progress for each challenge it
    touches, so it can refresh their entry from those rows; a hand mark on removes one class from their
    "still needs" with no reads, a mark off needs one index check (~3 rows) for a covering ride.
  - Never let the browser write the shared row (a rider could fake their entry).
  - The browser can save reads on the buddies view: it already has the viewer's own progress, so it can send
    its done list or intersect "we both still need" itself; that skips ~800 of the view's 818 rows. It can't
    help the rebuild (D1 reads happen on the server, and the browser holds no one else's rides).
  - Parse time: 0.5 ms at 300 riders, 1.9 ms at 1,000 (Node); the server filters out riders the viewer may not
    see, so it parses anyway. Keep the JSON compact (bit sets, not index lists).

## Origins (Google Sheets + Apps Script prototype)

Moved from the old README.md.

Challenge progress, buddy finder and Strava power overlay for RedditPZ riders, moving from the
Google Sheets + Apps Script prototype to Cloudflare. Built to the conventions of
sourdoughrides.com's `worker/` (Hono, Kysely over D1, vitest in the Workers runtime) so it can be
offered there as merge requests later.

Ported: `boot`, `me`, `progress`, `buddies`, `sync`, `join`, `settings`, `challengeView`, `toggleManual`,
`friendSearch`, `friendAdd`, `friendRemove`, `image`, `stravaConnect`, `stravaDisconnect`, `power`. Every
Apps Script call is ported. Strava sign-ins live in `strava_links` (migration 0002).
The API kept the Apps Script `doPost` request/response shape; `migrations/` started as one table per Sheet tab;
`match.ts` started as a line-for-line port of the Apps Script matching rules.

### Copying the data from the Sheet (do not run)
This was how the beta's D1 was first filled. **Running it now would empty every table** and replace it with the
old Sheet's data.

1. In the Sheet: **RPZ Admin > Export tables for Cloudflare**. It saves `rpz-d1-export.sql` to your Drive.
2. Download that file into this folder, then:

```sh
npx wrangler d1 execute rpz --remote --file rpz-d1-export.sql
rm rpz-d1-export.sql                   # it holds riders' details: don't commit it
```

Re-run both steps any time to refresh the Cloudflare copy (the file empties each table first).

