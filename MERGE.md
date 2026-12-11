# Merge plan: RPZ Challenges → sourdoughrides.com

Read CLAUDE.md first. Sean's repo rules (worker/AGENTS.md) apply to every MR: cost arithmetic in
each MR, ~3 ms CPU per miss, no new Cloudflare products without sign-off, registry-checked
packages, parity for signed-out pages, `/program/:friendlyName` stays no-store.

## Goal and end state

Riders use sourdoughrides.com for everything by **Program 30, Mon Jan 4, 2027**:
- Sean's site keeps classes, ride profiles, graphs, timer, programs list (core DB `DB`).
- Rider features (progress, buddies, sync, group ride, saved power, Strava overlay, feedback) live
  in Sean's worker under `src/rpz/`, using the separate rider database `RPZ_DB` (already exists there,
  migrations in `worker/migrations-rpz/`), behind the `RPZ_SIGNIN` flag until launch.
- Beta riders' data (accounts, synced rides, friends, settings, saved power) carries over; no re-sync
  (Sean agreed Dec 5).
- spinzalot.github.io/redditpz becomes a pointer to sourdoughrides.com; rpz-worker is retired after a
  rollback window.

## Table mapping (our `rpz` → Sean's `RPZ_DB` unless noted)

| Ours | Theirs | Plan | Open questions |
|---|---|---|---|
| `riders` | `accounts` (account_id, name, created_at) | **map**: Sean's account_id is `crypto.randomUUID()` (made on first sign-in), not `<provider>:<subject>`; find each rider's account through `identities`. Rider columns go in a **separate profile table keyed by account_id, `ON DELETE CASCADE`** (keeps `accounts` small; every sign-in reads it) | — (Dec 6) |
| `identities` | `identities` (PK provider, subject → account_id, name, added_at) | **map**: look up (provider, subject); found → use that account_id; not found → insert `accounts` (new UUID) + identity rows. added_on→added_at. CHECK limits provider to `google`/`discord` (widen if Reddit sign-in lands) | — (Dec 6) |
| `challenges`, `classes`, `type_rules` | — (Sean's `custom_program`, `custom_program_rides`, `peloton_rides` in `DB`) | **new** in RPZ_DB first; later derive programs from Sean's tables (Sean OK, Dec 6). Filter definitions: allow-listed fields, query plan and rows read in the MR | — |
| `completions` | — | **new** | Row count for carry-over (beta: 17 riders; check at export) |
| `manual`, `friends`, `group_rsvps` | — | **new** | — |
| (cache) | — | **new `buddies_snapshot`**: one row per challenge, JSON "who still needs which class" + `built_at`; replaces the 5-min cache (see Buddies below) | Size measured Dec 6: 250-class challenge 122 KB at 300 riders, 386 KB at 1,000 (≤ 2 MB). Full rebuild vs patch: open (below) |
| `power_traces` | — | **new**, in D1 as-is (5 s readings, ≤5 rows per rider; Sean OK Dec 6). /privacy must cover it | — |
| `strava_links` | — | **new**; Strava app stays Jim's (client 298650), pointed at sourdoughrides.com after approval + merge | — |
| `feedback` | `contact_message` (DB, Sean's contact form) | **drop the table**: feedback goes to a Discord channel (webhook); Sean pipes his contact form there too | — |
| `admins`, `admin_riders` | Sean's roles | **drop**: Sean is adding roles; Jim gets admin (near-full access) | — |
| `usage_*` | Sean's own usage tracking | **drop**: Sean wants neither; his tooling infers cost from each MR | — |

## Route mapping

| Ours (`POST /rpz/api` `{action}`) | Theirs | Conflict? |
|---|---|---|
| `signin`, `link`, `unlink`, `me` | `POST /rpz/api/signin/google`, `/link/google`, `GET /discord/start`, `/discord/callback`, `POST /unlink`, `/signout`, `/delete`, `GET /me` | **Yes**: use Sean's auth and **cookie session** for all rider routes; drop our body token (Dec 6) |
| `boot`, `progress`, `buddies`, `sync`, `toggleManual`, `challengeView`, `join`, `settings`, friends, group ride, graphs, power | none | **One route per action** under `/rpz/api/…` (e.g. `GET /rpz/api/progress/:id`, `POST /rpz/api/sync`); `/rpz/api` stays the base (Dec 6) |
| `GET /power-on` | none | Keep, CORS to members.onepeloton.com (Sean OK, Dec 6) |
| `image` (PNG proxy) | Sean's CDN | **Drop**: same origin after merge |
| admin actions, usage, feedback list | `/admin/*`, Sean's roles | **Drop**: Sean's roles/admin cover them; feedback goes to Discord |

## Auth and identity

- Both sides: Google + Discord, one account with several identities, no email kept (ours has email
  for pre-Nov-2026 accounts: drop on migration).
- Shared sign-in apps (Discord team, Google project with Sean as co-owner) → subjects match.
- Rule: carry an account over when its (provider, subject) has no Sean account yet (new UUID + identity
  rows); if it has one, attach our rider data to Sean's account_id. All of one rider's identities must
  land on the same account_id. Staging has only Jim's and Sean's test accounts: Sean deletes his before
  launch; the import skips accounts/identities that already exist.

## Buddies snapshot (Sean, Dec 6)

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

## Data migration

1. Export from `rpz` (`wrangler d1 export rpz --remote`) on cutover day, after freezing writes
   (feature flag / read-only banner on the beta).
2. Transform (script, in this repo `scripts/merge-export.*`): build rider_id→account_id (UUID) via
   Sean's `identities`, rewrite it in every rider table (both columns of `friends`), drop email, drop
   usage/admin/feedback tables.
3. Import into Sean's `RPZ_DB` staging, verify counts and spot-check 3 riders' progress, then prod.
- **Saved power from before Rides Sync v6:** skip (or delete) `power_traces` rows saved before Dec 7, 2026: their
  readings are Peloton's every_n=5 values, about 5% high. At most 5 per rider, and they roll off as riders sync
  (the first v6 sync resends the newest 5 and replaces them). `saved_on` is a date only, so rows v5 saved on the
  morning of Dec 7 (v6 went out at 11:50 CST) can't be told apart; by cutover they will have rolled off anyway.
- **Rollback:** keep the beta running read-only for 2 weeks; if the merged site fails, switch the
  beta back to read-write and point riders back (no data written on Sean's side is lost: re-export).

## Phases

### 1. Schema/migrations (Sean's `migrations-rpz/`)
- [x] Agree table names/keys with Sean (table mapping above; Dec 6)
- [x] Write migrations for rider tables + indexes (merged Dec 7 as `migrations-rpz/0003_challenges.sql`,
      `0004_riders.sql`, after Sean's `0002_account_roles.sql`; our table names kept, `rider_id` → `account_id`)
- [x] Cost arithmetic for the MR (`merge/mr-01-rider-tables.md`, from `scripts/measure-rpz-db.mjs`)
- [x] MR !53 merged Dec 7, with Sean's review changes (below). Tables, columns, foreign keys and indexes
      as designed (checked Dec 7 against `main`; his drift check passes).

**Sean's review changes (Dec 7) that later phases must follow:**
- `classes.added_on` is an **ISO 8601 UTC timestamp**, not `YYYY-MM-DD`: it is compared with
  `riders.last_sync_on`, and a date sorts before every timestamp of that day. Port `addedSinceSyncQuery`
  to compare full timestamps (no `substr(…, 1, 10)`); the data move converts our dates (e.g. to `…T00:00:00.000Z`).
- `riders.peloton_username` is `COLLATE NOCASE` on the column, so plain `=` ignores case and seeks
  `riders_by_username`. Not unique (nothing verifies the name): lookups by username (friend add, `/power-on`,
  the data move) must handle more than one account.
- `buddies_snapshot` has no foreign key to `accounts`: the buddies MR must make "Delete my account" update
  the snapshots, or a deleted rider stays in the JSON. Growth: about 375 bytes per sharing rider (2 MB ≈ 5,000
  riders on one challenge).
- `strava_links.access` / `refresh` must be stored **encrypted** (AES-GCM, key in a Worker secret, random IV
  per row) and never logged or returned; this applies to the Strava port and to the data move.
- `friends` refuses a row listing yourself (`CHECK (account_id <> friend_id)`); the data move drops any.
- 0/1 CHECKs on `hidden_by_default`, `retired`, `power_save`.
- Sean added `account_roles` (`admin` role, granted by hand; gated `/rpz/admin`), for Jim's admin access.
### 2. Worker API
- [x] Decide route style: one route per action, cookie session (Dec 6)
- [x] Split into three MRs (Jim, Dec 7; prompts in PROMPTS.md):
- [x] 2a: profile, join, settings, challenge view, progress, sync (full sync in 500-ride parts), hand marks,
      Peloton saved power, `/power-on`. Branch `claude/rider-routes-2a` pushed Dec 7 (one commit, `check` and
      `test:all` pass locally on the identical tree); MR text in `merge/mr-02a-rider-routes.md`; **MR !54 opened Dec 7**; Sean approved with suggestions Dec 8 and pushed fixes himself (c3d5c4d, 87c7652); **merged Dec 8
      (bdb1e4de)**, **live on staging** (checked Dec 8: `GET /rpz/api/power-on?u=test` answers `{"on":false}`, so the
      route, the `RPZ_SIGNIN` flag and RPZ_DB's rider tables are there; no build status reaches GitLab, so check
      staging itself or Cloudflare's Deployments page). Decisions below.
**Phase 2a as built (Dec 7), for the later phases:**
- Routes (`src/rpz/rider-api.ts` in Sean's worker; queries `riders.ts`, `power.ts`; `match.ts`, `dates.ts` ported
  unchanged): `GET /profile?challenge=ID` (was `me`/`boot`: profile plus that challenge's progress, no buddies;
  `rider: null` before joining), `GET /progress/:id?retired=1&programs=0`, `POST /join`, `/settings`,
  `/challenge-view`, `/sync`, `/manual`, `/power-save`, `/power` (was `savePower`), `GET /power/:workoutId` (was
  `powerTrace`), `GET /power-on?u=`. The saved-ride part of `recentRides`/`rideTraces` is `profile.rider.powerRides`
  plus `GET /power/:workoutId`; the rest of those two actions is Strava (2c).
- **Response shape changed (the UI phase adapts):** plain JSON, errors `{ error }` with a status (400 bad input,
  401 signed out, 404 unknown, 409 not joined / refused), no `{ok, data, ms, d1}`; write routes answer
  `{ profile }` instead of `me`. Sync's body is `{ csv, full?, from?, part? }` (was `csvText`); its answer is
  structured (`cycling`, `matched`, `added`, `challenges: [{id, done, total}]`, `newly`, `misses`, `missCount`)
  plus the old `report` text, and `profile` except on non-final parts. Hand marks are `POST /manual {challengeId,
  classId, on}` (explicit on/off, not a toggle), so the page sends the state it shows.
- **Full sync in parts:** at most 500 rides a request (`SYNC_MAX_RIDES`; matching takes about 1 ms for 500 rides
  with numeric offsets, 6 ms with zone names like `(CDT)`). The browser splits the trimmed CSV (header on each part)
  and sends `part: {index, count}` in order, stopping on an error. Each part stores its rides; only the last records
  the sync (`last_sync_on`, `full_owed`), so an unfinished full sync still leaves the rider owing one.
- **Full or ordinary is never guessed (Sean's fix, Dec 8):** a request with `part` is full unless it says
  `full: false`; a single request is ordinary unless it says `full: true`. The page must send `full: true` for a
  whole-history sync that fits in one request. A rider's first ordinary sync leaves every active challenge owing a
  full one. The 500 cap counts lines ended by `\r` too.
- **Usernames:** `/join` allows a name another account holds (Jim, Dec 7) and answers `sharedName: true|false`
  (Dec 8: nothing more, no count or sign-in method) for a hint ("if that's you, sign in the way you did before
  and link this one"); the beta's `peloton:` history
  claim is gone. `/power-on` is on when any holder has saving on.
- **Hooks for 2b** (the buddies snapshot): sync's last part (or an unchunked sync) with new rides, `/manual`,
  `/join`, `/settings` (visibility), and account delete in `api.ts`.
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
**Rows-read scenarios (Dec 8), for 2b and later:**
- Figures are the same at 50, 300 and 1,000 riders for every route. As a 300-ride rider: profile 54 (+ 1,302 for
  250-class progress in the same batch), progress 206 / 1,305 (1,000-ride rider: 264 / 1,818), join 51 (second join
  61), settings 57, challenge view 66, power switch 56, hand mark 7 / 6, power save 27 / 47, trace 5, `/power-on` 3,
  ordinary sync 240 (3 new in a 250-class challenge: 1,534), 500-ride part 1,492 with none new / 3,409 with 100,
  last part 2,864 (1,000-ride rider). Each difference from !54's table is explained in the MR text: !54's seed had
  15 type rules (grid order reads 23, not 8), measured a second join, and its sync files spanned fewer air-time
  ranges and started near the newest stored rides.
- A sync reads about 4 rows per air-time range of the file's classes (at most 40 ranges in an ordinary sync), and
  each part reads the rider's stored rides from its first ride on (a primary-key range): the first part of a
  re-sync by a 1,000-ride rider reads all 1,002. New riders have nothing stored, so their parts read almost none.
- 2b adds buddies, friends and group-ride scenarios to `RPZ_SCENARIOS` (scripts/lib/measure-rpz.ts; the seed already
  has friends and RSVPs); `--sql` measures draft statements against the seeded RPZ_DB.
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
- [x] **Follow-ups on `claude/rpz-2b-followups`** (pushed Dec 9, from cb362faf; `check` and `test:all` pass on each
      commit; **MR !57 opened Dec 9**, note posted on #58):
      - d6efab89: size guard (`SNAPSHOT_GUARD` 1.9 MB; a full row keeps its old data, the rider's write goes through;
        closes #59), RSVPs deleted 14 days after the ride by the monthly cron (no daily cron exists; closes #60),
        group-ride card keeps mine + newest past 1,000 replies, exact search hides Nobody riders, CPU bench script.
      - 3cd652bd: Jim's choice on #58: several accounts under one username → 409 with `choices` (id, month joined,
        synced?), the page sends `pick`; Nobody riders can't be added. Separate commit so Sean can drop it.
      - Deferred: friend-search rate limit, to share whatever rule `/power-on` gets.
      - UI phase must handle `POST /friends` 409 `choices` → a picker, then resend with `pick`.
      - Sean reviewed Dec 9 (approve with fixes, nothing blocking) and fixed every finding himself (c18459e6): the
        holders read skips Nobody riders and a pick must be one of the oldest 10 addable holders; the guard counts
        bytes; a test takes the rebuild's over-the-guard branch; "never past 2 MB". **!57 merged Dec 9** (19:54 UTC, as
        9008c0f7); Sean closed #58 as decided (the picker).
**Phase 2b as built (Dec 8), for the UI phase and the data move:**
- Routes (`src/rpz/buddies.ts`, registered in `rider-api.ts`): `GET /buddies/:id`, `GET /friends`,
  `GET /friends/search?q=`, `POST /friends {username, on}`, `GET /group-ride?key=sat`, `POST /group-ride {key?,
  eventId, status}` (`""` takes an answer back; 409 for a ride no longer shown).
- **Snapshot: each write rewrites only the writer's entry** (one `json_set` statement computed in D1); the whole row is
  rebuilt only when missing or stale (classes or dates changed): by the view (second round trip) or by a sync (same
  statement); a hand mark/join/settings empties a stale row (`{}`). Hooks: sync (each touched challenge, every part),
  `/manual`, `/join`, `/settings` (name/visibility; Nobody removes), `/delete` (entry removed before the account).
  Row JSON: `{v, d: [count_from, count_to], w: [from, to] epoch, c: [[id, title, instructor, len, type, air, program,
  week, slot]…], r: {account_id: {u, d, v, x: [done indexes into c]}}}`.
- **A migration that adds, retires or changes a challenge's classes must `DELETE FROM buddies_snapshot WHERE
  challenge_id = …`** (README rule; the write-time comparison catches one that forgets).
- **Response shapes the UI adapts to:** the buddies view sends `{challenge, visibility, classes: [{id, title,
  instructor, len, type, air, program, week, slot}], riders: [{username, discord, friend, done: [class indexes]}]}`:
  the page drops the viewer's done classes (it has their progress), filters by selected riders/programs, counts and
  sorts (Jim, Dec 8: "Browser drops"). Friends entries are `{username, sharing, accounts}` (a name several accounts
  use is listed once). Group ride adds `others: {in, maybe}` (replies the viewer may not see by name).
- **Choices (Jim, Dec 8):** RSVP names follow visibility (Everyone; Friends: riders they list; always yourself);
  friend search matches the start of a name (index range), not "contains"; adding a name lists every account using it
  (replaced Dec 9 by the picker, !57: several holders → choose one).
- **Figures** (each scenario names its rider; `measure:rows -- --rpz --riders 50,300,1000`): buddies view 15–20 rows at any count;
  rebuild 44k/244k/803k at 50/300/1,000 riders; entry about 2,900–3,600 rows (hand mark 3,551, ordinary sync with 3
  new 4,475, settings 969, join 958, start sharing 5,283); friends 15, search ≤ 43, add/remove 26/27; group ride
  125 + 3 per reply. Month at 1,000 riders ≈ 160M rows read (0.6% of 25B) vs up to ≈ 37B rebuilding on every write.
  Snapshot ≈ 550 bytes per sharing rider + class list: 402 KB at 700 sharing riders (250 classes), 2 MB at ≈ 3,600.
  View CPU (parse, filter, send; Node 22, method in the MR text): 0.8 ms at 210 sharing riders, 2.5–3 ms at 700
  (405 KB row, 335 KB answer). The earlier 1.6 ms / 240 KB didn't reproduce. Near the 3 ms average ceiling at 700:
  well past that on one challenge, split the row or cache the view.
- **Move onto main (Dec 8) found:** the figures are unchanged; settings and hand marks were always measured as the
  1,000-ride rider (the old text said 300); join under a taken name is 957; the friend search's `q.length < 2`
  check was redundant (`USERNAME_RE` needs 2+) and is gone; one scenario-name lookup in `measure-rpz.test.ts`
  followed the renames. Rebuilding the whole row on every write would be up to ≈ 37B rows a month (803k a write),
  not the ≈ 9B (36%) the draft quoted from !53's 177k.
- [x] **2c-2 Synced from Peloton (MR A, Dec 10):** built on `claude/rpz-synced-from-peloton` (**d2aad440**, one
      commit on 9008c0f7); `check` and `test:all` pass locally on the identical tree (1,720 pool, 163 Node tests; the
      pushed tree downloaded and diffed: identical). MR text in `merge/mr-2c2-synced-from-peloton.md`. **MR !59 opened
      Dec 10** (Jim's go); **Sean merged it Dec 10, 05:11 UTC.** Every rule was broken once and a test failed (41 breaks). As built, below.
- [x] **2c Strava Connect (MR B, Dec 11):** built on `claude/rpz-strava` (**4c100b3b** + **1938ddcc**, comments and
      README only: Strava's limit is 999; on 37c53812, !59's merge); `check` and `test:all` pass locally on the
      identical tree (1,756 pool, 163 Node tests; the pushed tree downloaded and diffed: identical). MR text in
      `merge/mr-2c-strava.md`. **MR !60 opened Dec 11** (Jim's go), **merged Dec 11 (40a1d971)** after Sean's review ("approve with fixes"; sealing, cap
      guard, refresh compare-and-swap and `/delete` order each confirmed by mutation). His fix commit **1a24774a**: only
      Strava's athlete limit (`errors[].field == "limit"`) is `strava-full` (a 429 or other 403 is `failed`); a refused
      refresh or a token that won't open (key changed) answers 409 "Connect Strava again"; a callback whose write throws
      revokes the new token; disconnect answers 503 before the unlink when Strava isn't set up; power prefers an activity
      with watts. Follow-ups in his **issue #61** (state bound to the session, per-account throttle on Strava GETs,
      revoke via `waitUntil`, one athlete on two accounts, `limit(500)` without ORDER BY, `Env` cast, no key id). 27 rules broken once each, every one caught (two tests fixed on the way). As built, below. Admin views and
      feedback moved to D; the port checklist is below.
**Strava as built (Dec 11, MR B), for the UI phase and the data move:**
- Jim's choices (Dec 11): the cap is **999** on the server (`STRAVA_MAX_ATHLETES`, nobody exempt), **Strava's own
  limit for Jim's app (raised to 999)**; Strava's own athlete-limit refusal comes back as `strava-full` too (other refusals are `failed`, Sean's 1a24774a). **No number is shown
  to riders.** Jim watches the count and asks Strava for more at **900**, then raises `STRAVA_MAX_ATHLETES` with it; connect is a **server round trip**
  with a state cookie (like Discord); Jim's Strava app's callback domain moves to sourdoughrides.com **at the user
  move (Dec 20)**, with `STRAVA_CLIENT_ID = "298650"` set then (empty until then in production: the Strava routes answer 503);
  **staging tests with a separate Strava test app** (Jim, Dec 11): after !60's merge, set on **staging only**
  `STRAVA_CLIENT_ID` = the test app's id and the secrets `STRAVA_CLIENT_SECRET` (test app's) and `STRAVA_TOKEN_KEY`
  (its own key, not production's); the test app's callback domain is the staging host. No code change: `baseUrl`
  gives staging's callback. Production stays empty until Dec 20, then Jim's app 298650; the test app never goes to
  production, and tokens sealed on staging don't open in production;
  **account delete revokes** the app's Strava access (best effort).
- Routes (`src/rpz/strava-api.ts`, client and queries `src/rpz/strava.ts`): `GET /strava/start?mobile=1` (302 to
  Strava; `mobile=1` uses `/oauth/mobile/authorize`, the page sends it on touch devices as the beta did),
  `GET /strava/callback` (302 to `/settings#rpz=strava-<outcome>`: connected, cancelled, expired, failed, full,
  scope, signed-out, join-first), `POST /strava/disconnect` → `{profile}`, `GET /strava/power?rodeAt=&len=`
  (was `power`), `GET /strava/recent?page=` (was `recentRides`' Strava part; `{rides: [{id, name, start, secs,
  sport, power, hr, classId, classTitle, lengthMin}]}`), `GET /strava/activity/:id?len=` (was `rideTraces`' Strava
  part; `{id, ftp, watts, heartrate, cadences}`). Power answers `{id, name, start, avgWatts, cadence, hr, ftp, watts,
  heartrate, cadences}` as the beta did. Errors `{error}` with 409 (not connected, access removed), 404, 429, 502,
  503 (not set up). Profile rider adds `strava: {connected, name?, ftp?}`.
- **The UI phase (D):** Settings › Graphs reads `profile.rider.strava`; Connect is a plain link to
  `/rpz/api/strava/start` (`?mobile=1` on touch); Settings reads `#rpz=strava-…` for the toast; `strava-full` gets a
  message with no number and no "pending expansion" wording (no count is sent: it would read every link on each
  profile). D's admin view shows the Strava connect count, for the 900 check. The saved-ride
  half of Recent rides is `profile.rider.powerRides` + `GET /power/:workoutId` (2a). /privacy must cover the Strava
  link (Sean's privacy page has no Strava yet).
- **Tokens:** sealed `v1.<iv>.<ct>` (AES-GCM, secret `STRAVA_TOKEN_KEY`, random IV per write, account id + column as
  associated data); **the data move (E) seals the beta's plaintext tokens with `sealToken(key, account_id, column,
  token)`** for the new account id, and copies athlete id, name, FTP, expiry, `connected_on`. No key rotation: a new
  key means every rider reconnects.
- Figures: profile and every route answering with it +2 rows (1,356 → 1,358); start 15, callback 29, disconnect 58,
  power 5 (6 with a refresh), recent 37, activity 5. Traces CPU 0.7 ms (45 min) / 2.7 ms (4 h):
  `scripts/bench-strava-traces.ts` in Sean's repo.

**Port checklist: every beta action (Dec 11)** (`ACTIONS` in `src/rpz/api.ts`, plus `GET /power-on`). Ported = on
Sean's worker, all merged (B = MR !60, merged Dec 11). Nothing is unaccounted for.

| Beta action | Status | On Sean's worker |
|---|---|---|
| `signin` | ported (Sean's sign-in) | `POST /signin/google`, `GET /discord/start` + `/discord/callback` |
| `link` | ported (Sean's sign-in) | `POST /link/google`, `GET /discord/start?mode=link` |
| `unlink` | ported (Sean's sign-in) | `POST /unlink` (also new: `/signout`, `/delete`) |
| `me`, `boot` | ported, 2a (!54) | `GET /profile?challenge=ID` (profile + that challenge's progress); account and methods in Sean's `GET /me` |
| `progress` | ported, 2a | `GET /progress/:id?retired=1&programs=0` |
| `sync` | ported, 2a + A (!59) | `POST /sync` (500-ride parts; `pelotonUserId`/`pelotonUsername`) |
| `join` | ported, 2a | `POST /join` |
| `settings` | ported, 2a | `POST /settings` |
| `challengeView` | ported, 2a | `POST /challenge-view` |
| `toggleManual` | ported, 2a | `POST /manual {challengeId, classId, on}` |
| `powerSave` | ported, 2a | `POST /power-save` |
| `savePower` | ported, 2a | `POST /power` |
| `powerTrace` | ported, 2a | `GET /power/:workoutId` |
| `GET /power-on` | ported, 2a + A | `GET /power-on?u=&pid=` |
| `buddies` | ported, 2b (!56) | `GET /buddies/:id` (snapshot replaces the 5-minute cache) |
| `friendSearch`, `friendAdd`, `friendRemove` | ported, 2b + !57 + A | `GET /friends/search?q=`, `POST /friends {username, on, pick?}`, `GET /friends` |
| `groupRide`, `groupRsvp` | ported, 2b | `GET /group-ride?key=sat`, `POST /group-ride` |
| `stravaConnect` | ported, **B** | `GET /strava/start` + `/strava/callback` |
| `stravaDisconnect` | ported, **B** | `POST /strava/disconnect` |
| `power` | ported, **B** | `GET /strava/power?rodeAt=&len=` |
| `recentRides` | ported: saved rides 2a, Strava **B** | `profile.rider.powerRides`; `GET /strava/recent?page=` |
| `rideTraces` | ported: saved 2a, Strava **B** | `GET /power/:workoutId`; `GET /strava/activity/:id?len=` |
| `feedback` | **coming in D** | a route posting to the Discord channel (webhook), no table (Dec 6) |
| `adminList` | **coming in D** | admin views (sign-ups, methods, Strava) under Sean's roles (`/rpz/admin`); Sean's `/admin/signups` already lists accounts |
| `adminFeedback`, `adminFeedbackDelete` | **dropped** | no feedback table (Dec 6): the Discord channel is the list |
| `image` | **dropped** | same origin after the merge (Sean's CDN) |
| `adminUsage`, `adminCfImport` (and the usage meter) | **dropped** | Sean owns usage; cost comes from each MR |
**Synced from Peloton as built (Dec 10, MR A), for the UI phase and the data move:**
- Schema (`migrations-rpz/0005_peloton_account.sql`): `riders.peloton_user_id`, `riders.synced_on` (the beta's
  `verified_on`), partial unique index `riders_by_peloton_id`. **The data move copies both** (`verified_on` →
  `synced_on`).
- `POST /sync` body adds `pelotonUserId` + `pelotonUsername` (both or neither; else 400). Answer adds
  `peloton: {status, notice}`, status `""` / `new` / `synced` / `renamed` / `kept` (the beta's `verify`, with
  `verified` → `synced`). Refusals are 409 with `{error}`. Rule: `pelotonCheck` in `riders.ts`, the beta's
  `verification()`. Its notices say "another account here", and don't suggest linking (later).
- Profile rider adds `synced`, `syncedOn`, `pelotonUserId`. Lists: friends entries and buddies riders add `synced`;
  group-ride `rsvps` add `synced`; **friend search answers objects** `results: [{username, synced}]`; `POST /friends`
  choices are `{id, joined, rides, synced}` (`rides` = has synced rides, was `synced` in !57).
- Friend add: several holders and exactly one synced → that one is added (200); otherwise 409 `choices`, synced
  holders first. `/power-on?u=&pid=`: by id first; the name fallback skips accounts synced from another id.
- Snapshot entries gain `s` (1/0); the profile-only entry update now writes `u`, `d`, `v`, `s`. A sync runs it only
  when name or check changes (and for the account losing an id).
- Figures: an ordinary Rides Sync sync once synced 243 (+3 over a file, no extra write); first sync 1,162, rename
  1,161, takeover 2,084; `/power-on` by id 5; friend search 45 (+2), settings 985 and join again 989 (+3). Month at
  1,000 riders ≈ 90k rows read plus ≈ 1.2M once.
- `measure-rpz.ts` scenarios may have a `teardown` (puts back ids and names); `rows-read-d1.ts` records writes too.

### 3. UI
- [x] Mockup agreed with Sean (Dec 5; answers in the Decisions log): https://claude.ai/artifact/NVFC4D5j2gurEE73gvX1oM
- [ ] Program/Challenge pages in Sean's menu, built to that mockup with **Option B** on the right
- [ ] Progress grid, buddies, group ride card, Graph ⚡ overlay, settings sections. The beta's two Progress page
      switches (Saturday ride card, 📈 Recent rides; both shown by default, per device) go **inside Settings › Classes**
      with its other switches, not in a section of their own (Jim, Dec 8). Classes then holds: show retired classes
      I've done (**off** by default), show Peloton program rides (**on**), 🎉 celebrate new check marks (on), the ride
      card (on), Recent rides (on). Retired/program match `GET /progress/:id`'s defaults (`?retired=1`, `?programs=0`
      change them).
- [ ] Help/Privacy merged into Sean's /help and /privacy (privacy covers everything stored)
- [ ] Rides Sync pointing at sourdoughrides.com. **iPhone/iPad: the Shortcut only** (no bookmark set-up, no "Copy
      the link" step); **computers and Android: the Chrome (or other browser) bookmark**; the Peloton workouts CSV
      stays on every device as the backup for when a Peloton API change breaks the script (Jim, Dec 8). Note for
      Sean's MR: `peloton-sync.js` also runs as the "Rides Sync" Apple Shortcut (Run JavaScript on Webpage), so its
      `completion()` handling (call it at once when defined, then keep working in the page) must stay; both builds
      come from the one file.
### 4. Data move
- [ ] Export/transform script + dry run on staging
- [ ] Count and spot-check
### 5. Cutover
- [ ] Program 30 classes loaded
- [ ] `RPZ_SIGNIN` on in prod
- [ ] Beta read-only + banner pointing to sourdoughrides.com
- [ ] Rides Sync: the bookmarklet and the Shortcut both have the app URL and the `/power-on` URL built in. Publish a
      new Shortcut (new iCloud link) pointing at sourdoughrides.com, bump `VERSION` (and the app's
      `RIDES_SYNC_VERSION`) so older bookmarks and Shortcuts get the update message (on iPhone/iPad it points to the
      new Shortcut, not a new bookmark), and put the new link in Sean's Help and Sync UI
- [ ] Announce (Discord, Reddit)
- [ ] Retire rpz-worker after the rollback window

## Decisions log
- Dec 2: rider data in a separate D1 (`RPZ_DB`); sign-in Google + Discord; sign-in at bottom of ☰ menu and in Settings.
- Dec 2: MRs build against Sean's production site, not preview.sourdoughrides.com.
- Dec 2: timer `#at=` sync is its own MR.
- Dec 3: "Programs" and "Challenges" are separate pages/menu items.
- Dec 5: Jan 4 target is realistic; beta data carries over (Sean).
- Dec 5: Program 30 is a 9-week program starting Mon Jan 4, 2027.
- Dec 5: Program page mockup (https://claude.ai/artifact/NVFC4D5j2gurEE73gvX1oM), Sean's answers to its 8 questions:
  1. Styling: keep RPZ Challenges' look (green done tiles, zone strips) inside a sourdoughrides card.
  2. Split view (calendar left, classes right) for signed-in riders on computers and sideways phones: yes.
  3. **Option B**: the RPZ class pane and lists on the right (Next ride first; Ridden/Aired, Show done; Sean's
     zone-labeled graph; Graph, Peloton, Timer buttons), not his Next Ride card + schedule (A).
  4. Calendar narrows the right side (day, week, weekday, everything): yes.
  5. Compact full-width teal program header on phones (nothing hidden): yes.
  6. Menu: **add the top bar (☰) to program pages**, scrolling with the page like the rest of the site.
  7. Zone strips on by default, with the Zones button to turn them off.
  8. Page stays cached for everyone; signed-in progress loads from /rpz/api in the browser, space held: yes.
- Dec 5: Usage tracking is Sean's to own; we offer ours. Feedback must land where both Jim and Sean see it. Jim needs admin visibility (sign-ups, methods, Strava) via Sean's planned roles.
- Dec 6: Sean's answers to the open questions:
  1. One route per action; base stays `/rpz/api`. Use his cookie session; drop the body token. `/power-on` CORS OK.
  2. `account_id` is `crypto.randomUUID()`; (provider, subject) lives in `identities` (PK), CHECK google/discord. Migration looks riders up there, else inserts account + identity.
  3. Rider profile in a separate table keyed by account_id, ON DELETE CASCADE; /privacy updated for whatever is stored.
  4. Challenge/class lists start as RPZ_DB tables, derived from his tables later; filter definitions need allow-listed fields, plan and rows read.
  5. Saved power (HR/cadence included) fine in D1 as-is.
  6. Buddies: snapshot row per challenge, rebuilt on sync (not on read), replaces the cache.
  7. Feedback to a Discord channel (his contact form too). Usage: neither (his Claude infers cost from the MR). Jim gets the admin role (roles being built). Strava app stays Jim's.
- Dec 6 (Jim, phase 1 schema): keep our table names in RPZ_DB (profile table `riders`, keyed by `account_id`);
  every rider table cascades from `accounts` (friends on both columns); `riders` drops `email`, `buddy_opt_in`
  (folded into `visibility`, default `Nobody`) and `status`; `joined_on` → `created_at`. Other columns keep
  their names. `classes`, `manual`, `buddies_snapshot` cascade from `challenges`.

- Dec 8, MR !54 review (Jim): `/power-on` keeps `fresh` (dropping it would need a Rides Sync release for a
  small edge case); ask Sean for a per-visitor (IP) limit on `/power-on` only, e.g. 30 a minute, by a Cloudflare
  rule or in code, his choice (Sean deferred it at merge; not done yet). No limits on the signed-in `POST /sync` and `POST /power`. `/join`'s `sharedName`
  says only that another account uses the name (no count, no sign-in method); the page says "if that's you, sign
  in the way you did before and link this one".
  The rows-read table gets a committed tool: RPZ scenarios in Sean's `npm run measure:rows`, in a small MR before 2b
  (2b's snapshot cost question needs numbers Sean can rerun).
  "Ported unchanged" is now checked: `scripts/compare-match-port.ts <merged worker dir>` runs this repo's
  match.ts/dates.ts and the port on the same random input (Dec 8: 13,000 files, ~830k comparisons, no differences).
- Dec 8 (Jim, for the UI phase): the Progress page switches (Saturday ride card, Recent rides; shown by default)
  live in Settings › Classes on sourdoughrides.com. Rides Sync on iPhone/iPad is the Shortcut only (most iOS riders
  are expected to use it); the bookmark stays for Chrome on computers; the CSV download stays as the backup.
  The beta keeps its current Sync panel and Settings until cutover.
- Dec 9 (Jim): **Verified by sync**, a follow-up after !57 (FEATURES.md). Typed Peloton usernames can be squatted:
  the picker covers several holders of a name, not a squatter who joins first. Rides Sync already reads Peloton's
  `/api/me` (`me.id`, `me.username`) on Peloton's own site. Design:
  - A sync carrying `me.id` and `me.username` whose name matches the account's typed name (case ignored) marks the
    account verified and stores the Peloton user id (new column; privacy page names it when it ships).
  - The first verified sync takes Peloton's exact casing of the name.
  - Later syncs of a verified account follow renames: same Peloton id, new name → the stored name updates (friend
    lists point at accounts, so they follow). A rename never takes a name another verified account holds: keep the
    old name and flag it.
  - A **blue** check on the rider's name chip (friends, search, buddies, picker); green ✓ already means a ridden
    class and gray ✓ a hand mark.
  - Adding by name: exactly one verified holder → add it, no picker; none verified → add as today, marked "not
    verified yet"; several holders → the picker shows the checks.
  - Two accounts with the same Peloton id are one person (Google + Discord): offer to link them.
  - Limit: the server trusts what the browser sends, so a determined rider could forge a sync; it raises the bar
    from typing a name to forging a request, enough for this community. Invite links (send a friend a link over
    Discord) only if sign-ups open beyond the community.
- Dec 10, **Sean's answers on verified by sync** (they override the Dec 9 design where they differ):
  - Schema: `riders.peloton_user_id`, nullable, with a **partial unique index** (where not null).
  - **Linking two accounts needs a sign-in to both.** The id comes from the browser and can be forged; a forged id
    must never be enough to merge into someone's account. A shared id may only *suggest* linking.
  - **A sync claiming an id another account holds: the newer sync wins**; the other account loses its id and its
    check. (Refusing would let one forged sync lock the real rider out for good.)
  - Wording: the check, Help and Privacy say **"synced from this Peloton account"**, never "verified identity".
  - Same MR: **`/power-on` looks riders up by Peloton id** (Rides Sync sends it); keep the username lookup for older
    Rides Sync versions until they're gone.
  - Follow-an-RPZ-account check: left until forged syncs are a real problem.
  - Where: its own MR on Sean's worker (not inside 2c's Strava/admin MR), with the server parts; the page parts go
    with phase 3. The beta gets it first (PROMPTS.md Feature 15), with the same rules.

- Dec 10: the beta follows Sean's answers (newer sync takes a shared id, `/power-on` by id, "synced from this Peloton
  account" wording); beta rules and lessons below. Internal names stay `verified`/`verified_on` in the beta; Sean's
  worker uses `synced`.
- Dec 10 (Jim), MR A choices: the add-friend picker's old `synced` (has synced rides) is renamed `rides`, and
  `synced` means synced from the Peloton account; friend search answers `[{username, synced}]` objects (no page
  reads it yet, so no strings-plus-list as in the beta).
- Dec 10 (Jim), **MR schedule**: about one MR a day (holidays may slow it); users move on Dec 20, the start of the
  two weeks between programs, with Sean's site caught up to the beta first. A 2c-2 Synced from Peloton (Dec 10);
  B 2c Strava Connect + a port checklist of every beta action (Dec 11-12); Settings and Help outline, no MR (Dec 12);
  C phase 3a front-end core (Dec 13-15); D phase 3b social, graphs and beta parity (Dec 16-17); E user migration
  (staging dry run Dec 18-19, prod Dec 20); G polish (Dec 21-Jan 3); F Program 30 classes (~Dec 28, class list after
  Christmas). Details: FEATURES.md "Merge schedule".
  - Settings and Help are reorganized and reworded on Sean's site (outline first, Jim marks it up), not in the beta.
  - Android gets its own Sync steps in C and tuning with Foof in G.
  - iPhone/iPad on Sean's site: the Shortcut only, no bookmarklet (Dec 8, kept).
  - Admin views and feedback move from 2c to D. The beta freezes from Dec 11 (fixes only) and goes read-only on Dec 20.

- Dec 11 (Jim), MR B choices: Strava cap 999 enforced by the server (not 10, nobody exempt); connect as a server
  start/callback with a state cookie; the Strava app's callback domain moves at the user move (Dec 20); account
  delete revokes Strava access (best effort). Admin feedback list/delete are dropped (the Discord channel is the list).

## Synced from Peloton: what the beta build taught us (Dec 9-10)
- Schema for the merge: Sean's `riders` needs `peloton_user_id TEXT` + `verified_on TEXT` and a **unique partial
  index** (`WHERE peloton_user_id IS NOT NULL`); the data move copies both columns. `peloton_username` stays non-unique
  (`COLLATE NOCASE`), which fits: the id, not the name, is what's unique.
- Cost: the sync's check is two index seeks in its first round trip (who holds this id; who else holds this name),
  ~3 rows read more than a file sync, and no extra writes (the columns ride along on the `riders` update that already
  stamps `last_sync_on`). Taking a shared id costs one more write, only then: clear the other account's id and date
  **first in the same batch**, so the unique index never sees two holders. The unique index still settles two
  accounts syncing at the same moment (caught → "Sync again").
- What's still refused (before any write): rides whose Peloton name doesn't match an account not yet synced, and a
  synced account's rides from another Peloton id. Phase 2a's `POST /sync` (a full sync in parts) should check on
  **any** part, so a refused first part writes nothing.
- `/power-on`: one batch, two statements: by `peloton_user_id`, else by username (`COLLATE NOCASE`). With an id, the
  username fallback skips accounts synced from another id, so a renamed-into name can't answer for someone else.
  Rides Sync sends `&pid=` on `/power-on` too (same v7; no version bump: the username still works for older copies).
- The page must compare a verified rider's rides by **Peloton id**, not name, or a Peloton rename is refused on the
  page before the server ever sees it. Older bookmarks send no id: they still sync by name (and get the update nudge).
- The page's "nothing new" shortcut skipped the sync entirely; it must not while verification is due, or existing
  riders with no new rides never get verified.
- Response shapes: adding `verified` to objects is harmless; a list of plain strings (friend search) stays strings,
  with a separate `verified: [names]`, so an older page keeps working during the deploy gap.
- Still to learn from the beta: Peloton's real ids/usernames all pass `^[0-9a-f]{32}$` / `^[A-Za-z0-9_.-]{1,40}$`
  (anything else gets "That Peloton link is damaged"), and a real Peloton rename end to end.

## Synced from Peloton: open plan (name reclaim; not built, needs Jim's OK)
Today `join` refuses a name another account holds. Proposal for when the real owner is locked out by an
unverified holder:
1. `join` with a name held only by accounts **without the check** succeeds, flagged (`riders.name_claim = 1`); a
   holder with the check still refuses (as now). Both accounts show the name; neither has the check yet.
2. The **first verified sync** for that name wins: it sets the id as usual and, in the same transaction, marks every
   other unverified account with that name `name_lost = 1` (no data moves; rides stay with each account).
3. A `name_lost` account sees "Another rider verified this Peloton name. Pick the name you use on Peloton" at boot,
   and must rename (join-style check) before it can sync; buddies/friends show it as "(name pending)".
4. Name lookups that assume one account (`friendAdd`, exact friend search, `/power-on?u=`) prefer the verified one
   and skip `name_lost` ones.
Questions: allow claimed duplicates at all, or only after an admin looks? Forced rename vs automatic suffix for the
loser? Should friends who listed the loser be told?

## Open questions
- Reddit sign-in (deferred): would need Sean's provider CHECK widened.
