# Target system: RPZ on sourdoughrides.com (Sean's worker)

Our map of where the merge is going: how the beta's tables and actions map onto Sean's, the routes and response
shapes the front-end MRs build on, the rules his reviews set, the buddies snapshot, what the beta taught us, and
the cost figures. **Sean's repo is the source of truth** (code, README, `migrations-rpz/`); this file describes
interfaces only. Never copy his code here, and never write his repo's address or owner (it is in the RPZ
Challenges environment's description). How to work in his repo: MERGE.md "Working in Sean's repo". Beta-side
behaviour: docs/beta/ARCHITECTURE.md. Why it is this way: docs/DECISIONS.md.

**Read by section, not whole.** Reading map:

| MR | Read |
|---|---|
| A Synced from Peloton | §1, §3 (sync, friends), §5, §6 |
| B Strava | §1, §2 (`strava_links`, encryption), §3 (route mapping, conventions), §6 |
| C Front end, core | §3 (2a shapes, Synced from Peloton as built), MERGE.md "Phases to come" |
| D Social, graphs | §3 (2b shapes, follow-ups, picker, Synced from Peloton, Strava as built), §4; MERGE.md "Strava test on staging" |
| E User migration | §2, §3 (Synced from Peloton and Strava as built: columns, `sealToken`), §4, §5 |
| F Program 30 | §4 (the snapshot delete rule) |

Contents: §1 At a glance · §2 Data: tables and identity · §3 Routes and response shapes · §4 Buddies snapshot as
built · §5 Synced from Peloton on Sean's side · §6 Cost figures

## §1 At a glance

- **Databases:** Sean's site keeps classes, ride profiles, graphs, timer and the programs list in its core DB
  (`DB`). Rider features live in the separate rider database `RPZ_DB`, migrations in `worker/migrations-rpz/`.
- **Code:** `src/rpz/` in his worker: `rider-api.ts` (routes), `riders.ts` and `power.ts` (queries), `buddies.ts`
  (buddies, friends, group ride), `match.ts` and `dates.ts` ported unchanged from the beta (checked by
  `scripts/compare-match-port.ts`, see MERGE.md).
- **Routes:** one route per action under `/rpz/api`, on his cookie session; plain JSON with `{error}` + a status,
  not the beta's `{ok, data}`. A sync takes at most 500 rides, so a full sync goes in parts and only the last part
  records it.
- **Flags and roles:** everything rider-facing is behind `RPZ_SIGNIN` until launch; Jim's admin access is Sean's
  `account_roles` `admin` role, gated `/rpz/admin`.
- **Buddies:** `buddies_snapshot` holds, per challenge, the classes and each sharing rider's done list; each write
  rewrites only the writer's entry in D1; the whole row is rebuilt only when missing or stale. The buddies view
  sends done lists; the page drops the viewer's own done classes. Friend search matches the start of a name; RSVP
  names follow visibility.
- **Synced from Peloton (MR A, !59, merged Dec 10):** `riders.peloton_user_id` + `synced_on` (beta `verified_on`),
  rule `pelotonCheck` in `riders.ts`; sync answers `peloton: {status, notice}`; lists carry `synced`; friend search
  answers `[{username, synced}]`; picker choices `{id, joined, rides, synced}`; snapshot entries carry `s`.
- **Strava (MR B, !60, merged Dec 11):** `src/rpz/strava.ts` + `strava-api.ts`; tokens sealed AES-GCM (secret
  `STRAVA_TOKEN_KEY`, random IV, account id + column as associated data; the data move seals the beta's with
  `sealToken`); connect = `GET /strava/start` → Strava → `/strava/callback` (state cookie) →
  `/settings#rpz=strava-<outcome>`; cap `STRAVA_MAX_ATHLETES` 999; `/delete` and disconnect revoke at Strava.
  `STRAVA_CLIENT_ID` stays empty in production (routes 503) until Dec 20; staging gets a test app (MERGE.md).

## §2 Data: tables and identity

### Table mapping (our `rpz` → Sean's `RPZ_DB` unless noted)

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

### Auth and identity

- Both sides: Google + Discord, one account with several identities, no email kept (ours has email
  for pre-Nov-2026 accounts: drop on migration).
- Shared sign-in apps (Discord team, Google project with Sean as co-owner) → subjects match.
- Rule: carry an account over when its (provider, subject) has no Sean account yet (new UUID + identity
  rows); if it has one, attach our rider data to Sean's account_id. All of one rider's identities must
  land on the same account_id. Staging has only Jim's and Sean's test accounts: Sean deletes his before
  launch; the import skips accounts/identities that already exist.

### Sean's review changes (Dec 7) that later phases must follow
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

## §3 Routes and response shapes

### Route mapping

| Ours (`POST /rpz/api` `{action}`) | Theirs | Conflict? |
|---|---|---|
| `signin`, `link`, `unlink`, `me` | `POST /rpz/api/signin/google`, `/link/google`, `GET /discord/start`, `/discord/callback`, `POST /unlink`, `/signout`, `/delete`, `GET /me` | **Yes**: use Sean's auth and **cookie session** for all rider routes; drop our body token (Dec 6) |
| `boot`, `progress`, `buddies`, `sync`, `toggleManual`, `challengeView`, `join`, `settings`, friends, group ride, graphs, power | none | **One route per action** under `/rpz/api/…` (e.g. `GET /rpz/api/progress/:id`, `POST /rpz/api/sync`); `/rpz/api` stays the base (Dec 6) |
| `GET /power-on` | none | Keep, CORS to members.onepeloton.com (Sean OK, Dec 6) |
| `image` (PNG proxy) | Sean's CDN | **Drop**: same origin after merge |
| admin actions, usage, feedback list | `/admin/*`, Sean's roles | **Drop**: Sean's roles/admin cover them; feedback goes to Discord |

### Phase 2a as built (Dec 7): profile, progress, sync, hand marks, saved power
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

### Phase 2b as built (Dec 8): buddies, friends, group ride
- Routes (`src/rpz/buddies.ts`, registered in `rider-api.ts`): `GET /buddies/:id`, `GET /friends`,
  `GET /friends/search?q=`, `POST /friends {username, on}`, `GET /group-ride?key=sat`, `POST /group-ride {key?,
  eventId, status}` (`""` takes an answer back; 409 for a ride no longer shown).
- **Response shapes the UI adapts to:** the buddies view sends `{challenge, visibility, classes: [{id, title,
  instructor, len, type, air, program, week, slot}], riders: [{username, discord, friend, done: [class indexes]}]}`:
  the page drops the viewer's done classes (it has their progress), filters by selected riders/programs, counts and
  sorts (Jim, Dec 8: "Browser drops"). Friends entries are `{username, sharing, accounts}` (a name several accounts
  use is listed once). Group ride adds `others: {in, maybe}` (replies the viewer may not see by name).
- **Choices (Jim, Dec 8):** RSVP names follow visibility (Everyone; Friends: riders they list; always yourself);
  friend search matches the start of a name (index range), not "contains"; adding a name lists every account using it
  (replaced Dec 9 by the picker, !57: several holders → choose one).

### Phase 2b follow-ups as built (!57, merged Dec 9)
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

### Synced from Peloton as built (MR A, !59, merged Dec 10)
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

### Strava as built (MR B, !60, merged Dec 11 as 40a1d971)
- Jim's choices (Dec 11): the cap is **999** on the server (`STRAVA_MAX_ATHLETES`, nobody exempt), **Strava's own
  limit for Jim's app (raised to 999)**; a refusal from Strava comes back as `strava-full` too. **No number is shown
  to riders.** Jim watches the count and asks Strava for more at **900**, then raises `STRAVA_MAX_ATHLETES` with it; connect is a **server round trip**
  with a state cookie (like Discord); Jim's Strava app's callback domain moves to sourdoughrides.com **at the user
  move (Dec 20)**, with `STRAVA_CLIENT_ID = "298650"` set then (empty until then: the Strava routes answer 503);
  **account delete revokes** the app's Strava access (best effort).
- Routes (`src/rpz/strava-api.ts`, client and queries `src/rpz/strava.ts`): `GET /strava/start?mobile=1` (302 to
  Strava; `mobile=1` uses `/oauth/mobile/authorize`, the page sends it on touch devices as the beta did),
  `GET /strava/callback` (302 to `/settings#rpz=strava-<outcome>`: connected, cancelled, expired, failed, full,
  scope, signed-out, join-first), `POST /strava/disconnect` → `{profile}`, `GET /strava/power?rodeAt=&len=`
  (was `power`), `GET /strava/recent?page=` (was `recentRides`' Strava part; `{rides: [{id, name, start, secs,
  sport, power, hr, classId, classTitle, lengthMin}]}`), `GET /strava/activity/:id?len=` (was `rideTraces`' Strava
  part; `{id, ftp, watts, heartrate, cadences}`). Power answers `{id, name, start, avgWatts, cadence, hr, ftp, watts,
  heartrate, cadences}` as the beta did. Errors `{error}` with 409 (not connected, access removed), 404, 429, 502,
  503 (not set up, **disconnect included**: it answers 503 before the unlink). Profile rider adds `strava: {connected,
  name?, ftp?}`.
- **Strava's refusals (Sean's fix in !60, 1a24774a):** 401, a refresh Strava refuses (400/401) or a token that
  won't open (key changed) → 409 "Connect Strava again"; 429 → 429; 404 → 404; others and timeouts (10 s) → 502.
  On the code trade only Strava's athlete limit (`errors[].field` "limit", or a message naming athletes; never a
  429, not any other 403) means `strava-full`; a 429 or a bad secret is `strava-failed`. A callback whose write
  throws revokes the token it was just given. Power prefers an activity with power over a closer one without.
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
- Figures: profile and every route answering with it +2 rows (+1 for an account without a link; 1,356 → 1,358); start 15, callback 29, disconnect 58,
  power 5 (6 with a refresh), recent 37, activity 5. Traces CPU 0.7 ms (45 min) / 2.7 ms (4 h):
  `scripts/bench-strava-traces.ts` in Sean's repo (measured Dec 10).
- **Follow-ups (Sean's issue #61, open; none blocked the merge):** bind the OAuth state to the session (HMAC of the
  session hash, or a `__Host-` cookie); a per-account throttle on the Strava GETs (the app's shared limit is about
  100 per 15 min, 1,000 a day), or a short cache on `/recent`; revoke in `executionCtx.waitUntil` instead of making
  disconnect and `/delete` wait (up to two calls at 10 s); `strava_links.athlete_id` isn't unique (one athlete on two
  accounts: a disconnect revokes both); `recentClassesQuery` `limit(500)` with no ORDER BY; the `stravaCfg` cast
  around `Env`; no key id on sealed tokens. Review nits not in #61: traces past the ride's end carry the last reading
  as a flat tail; revoke failures aren't logged. Who builds them: ask Sean (ACTIVE_WORK.md).

## §4 Buddies snapshot as built

Still in force from Sean's Dec 6 plan (the rest of that plan is replaced; see docs/HISTORY.md): one row per
challenge with `built_at`; the view reads that row and the viewer's own rows in one batch; no Cache API; the
browser never writes the shared row (a rider could fake their entry); a D1 row is at most 2 MB.

- **Snapshot: each write rewrites only the writer's entry** (one `json_set` statement computed in D1); the whole row is
  rebuilt only when missing or stale (classes or dates changed): by the view (second round trip) or by a sync (same
  statement); a hand mark/join/settings empties a stale row (`{}`). Hooks: sync (each touched challenge, every part),
  `/manual`, `/join`, `/settings` (name/visibility; Nobody removes), `/delete` (entry removed before the account).
  Row JSON: `{v, d: [count_from, count_to], w: [from, to] epoch, c: [[id, title, instructor, len, type, air, program,
  week, slot]…], r: {account_id: {u, d, v, x: [done indexes into c]}}}`.
- **A migration that adds, retires or changes a challenge's classes must `DELETE FROM buddies_snapshot WHERE
  challenge_id = …`** (README rule; the write-time comparison catches one that forgets).

## §5 Synced from Peloton on Sean's side

The beta's rules: docs/beta/ARCHITECTURE.md "Synced from Peloton". Sean's answers (Dec 10) and the design (Dec 9):
docs/DECISIONS.md. Sean's worker names the flag `synced`, not `verified`. What the beta build taught us, for MR A
and the data move:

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

## §6 Cost figures

How to rerun them: MERGE.md "Working in Sean's repo" (`npm run measure:rows -- --rpz`). Full method and older
figures: the MR texts in `merge/`.

### 2a routes (rows-read scenarios, Dec 8)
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

### 2b: buddies, friends, group ride (Dec 8)
- **Figures** (each scenario names its rider; `measure:rows -- --rpz --riders 50,300,1000`): buddies view 15–20 rows at any count;
  rebuild 44k/244k/803k at 50/300/1,000 riders; entry about 2,900–3,600 rows (hand mark 3,551, ordinary sync with 3
  new 4,475, settings 969, join 958, start sharing 5,283); friends 15, search ≤ 43, add/remove 26/27; group ride
  125 + 3 per reply. Month at 1,000 riders ≈ 160M rows read (0.6% of 25B) vs up to ≈ 37B rebuilding on every write.
  Snapshot ≈ 550 bytes per sharing rider + class list: 402 KB at 700 sharing riders (250 classes), 2 MB at ≈ 3,600.
  View CPU (parse, filter, send; Node 22, method in the MR text): 0.8 ms at 210 sharing riders, 2.5–3 ms at 700
  (405 KB row, 335 KB answer). The earlier 1.6 ms / 240 KB didn't reproduce. Near the 3 ms average ceiling at 700:
  well past that on one challenge, split the row or cache the view.
