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
      (bdb1e4de)**. Decisions below.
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
- [ ] 2b: buddies (snapshot: full rebuild vs entry update, hooked into every write), friends, group ride
- [ ] 2c: Strava (encrypted tokens), Jim's admin views via Sean's roles, feedback (if wanted), check
      every action is ported or dropped
### 3. UI
- [x] Mockup agreed with Sean (Dec 5; answers in the Decisions log): https://claude.ai/artifact/NVFC4D5j2gurEE73gvX1oM
- [ ] Program/Challenge pages in Sean's menu, built to that mockup with **Option B** on the right
- [ ] Progress grid, buddies, group ride card, Graph ⚡ overlay, settings sections
- [ ] Help/Privacy merged into Sean's /help and /privacy (privacy covers everything stored)
- [ ] Rides Sync bookmarklet pointing at sourdoughrides.com. Note for Sean's MR: `peloton-sync.js` also runs as
      the "Rides Sync" Apple Shortcut (Run JavaScript on Webpage), so its `completion()` handling (call it at once
      when defined, then keep working in the page) must stay; both builds come from the one file.
### 4. Data move
- [ ] Export/transform script + dry run on staging
- [ ] Count and spot-check
### 5. Cutover
- [ ] Program 30 classes loaded
- [ ] `RPZ_SIGNIN` on in prod
- [ ] Beta read-only + banner pointing to sourdoughrides.com
- [ ] Rides Sync: the bookmarklet and the Shortcut both have the app URL and the `/power-on` URL built in. Publish a
      new Shortcut (new iCloud link) pointing at sourdoughrides.com, bump `VERSION` (and the app's
      `RIDES_SYNC_VERSION`) so older bookmarks and Shortcuts get the update message, and put the new link in
      Sean's Help and Sync UI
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

- Dec 9 (Jim): **Verified by sync** in the beta first, then in the merge. Rides Sync sends the Peloton user id
  (`/api/me` id, `&pid=`); the first sync whose Peloton username matches the rider's (case ignored) stores the id and
  date and takes Peloton's casing; same id + new username = rename (unless another account holds the name: keep the
  old one and say so); one Peloton id per account (a second account is refused: sign in the way you did before, or
  link). Blue check (green = ridden, gray = hand mark) on verified names in friends, friend search, buddies, group ride.
  CSV syncs verify nothing. Out of scope for now: automatic account linking, invite links, follow-an-RPZ-account check.

## Verified names: what the beta build taught us (Dec 9)
- Schema for the merge: Sean's `riders` needs `peloton_user_id TEXT` + `verified_on TEXT` and a **unique partial
  index** (`WHERE peloton_user_id IS NOT NULL`); the data move copies both columns. `peloton_username` stays non-unique
  (`COLLATE NOCASE`), which fits: the id, not the name, is what's unique.
- Cost: verification is two index seeks in the sync's first round trip (who holds this id; who else holds this
  name), ~3 rows read more than a file sync, and no extra writes (the columns ride along on the `riders` update that
  already stamps `last_sync_on`). The unique index also settles two accounts verifying at once (caught → clear message).
- Phase 2a's `POST /sync` (one part of a full sync per request) should verify on **any** part: it's the same rider
  and id each time, and a first sync that's refused must be refused before the first part writes anything.
- The page must compare a verified rider's rides by **Peloton id**, not name, or a Peloton rename is refused on the
  page before the server ever sees it. Older bookmarks send no id: they still sync by name (and get the update nudge).
- The page's "nothing new" shortcut skipped the sync entirely; it must not while verification is due, or existing
  riders with no new rides never get verified.
- Response shapes: adding `verified` to objects is harmless; a list of plain strings (friend search) stays strings,
  with a separate `verified: [names]`, so an older page keeps working during the deploy gap.
- Still to learn from the beta: Peloton's real ids/usernames all pass `^[0-9a-f]{32}$` / `^[A-Za-z0-9_.-]{1,40}$`
  (anything else gets "That Peloton link is damaged"), and a real Peloton rename end to end.

## Verified names: open plan (name reclaim; not built, needs Jim's OK)
Today `join` refuses a name another account holds. Proposal for when the real owner is locked out by an
unverified holder:
1. `join` with a name held only by **unverified** accounts succeeds, flagged (`riders.name_claim = 1`); a verified
   holder still refuses (as now). Both accounts show the name; neither has the check yet.
2. The **first verified sync** for that name wins: it sets the id as usual and, in the same transaction, marks every
   other unverified account with that name `name_lost = 1` (no data moves; rides stay with each account).
3. A `name_lost` account sees "Another rider verified this Peloton name. Pick the name you use on Peloton" at boot,
   and must rename (join-style check) before it can sync; buddies/friends show it as "(name pending)".
4. Name lookups that assume one account (`friendAdd`, exact friend search, `/power-on?u=`) prefer the verified one
   and skip `name_lost` ones.
Questions: allow claimed duplicates at all, or only after an admin looks? Forced rename vs automatic suffix for the
loser? Should friends who listed the loser be told?

## Open questions
- Buddies snapshot: full rebuild on every write (Sean's Dec 6 plan) vs patching the writer's entry (see
  Buddies above: 36% vs 1.7% of D1 reads at 1,000 riders). Decided in the buddies MR; doesn't block phase 1.
- Reddit sign-in (deferred): would need Sean's provider CHECK widened.
