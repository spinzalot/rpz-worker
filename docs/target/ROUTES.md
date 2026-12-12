# Target system: routes (Sean's worker)

Where the merge is going, at a glance, and the routes and response shapes on Sean's worker that the front-end MRs
build on, with what each MR built and Sean's rules from its review. Beta-side behaviour: docs/beta/ARCHITECTURE.md.
**Sean's repo is the source of truth** (code, README, `migrations-rpz/`); this file describes interfaces only. Never
copy his code here, and never write his repo's address or owner (it is in the RPZ Challenges environment's
description). How to work in his repo and which sections each MR reads: MERGE.md ("Working in Sean's repo", "Target
docs: reading map"). Why it is this way: docs/DECISIONS.md. Section numbers (§1-§6) are kept from the old
SOURDOUGH.md, so older references still find them.

**Read by section, not whole.**

Contents: §1 At a glance · §3 Routes and response shapes · §5 Synced from Peloton on Sean's side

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
  `STRAVA_CLIENT_ID` stays empty in production (routes 503) until Dec 20; staging uses Jim's app in a test window (MERGE.md).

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

### MR C1 as built (front end core, part 1; `claude/rpz-c1-front-end-core` at b4ed7bfb, MR !61 opened Dec 11)
- **New route shape:** `GET /profile?progress=0` → `{profile}` only (Settings and the handoff show no progress), one
  round trip, **56 rows** for the 300-ride rider (with `?challenge=CW-PZ`: 1,358). Any other `progress` value, or
  `progress` with `challenge`, is 400 with no round trip.
- **One script for every RPZ page:** `public/js/rpz.js` (plain JS, about 55 KB, 18 KB gzip), loaded as
  `/js/rpz.js?v=<first 12 hex of its SHA-256>` (`RPZ_JS_VERSION` in `src/rpz/assets.ts`; a test fails with the right
  value after an edit), `Cache-Control: public, max-age=31536000, immutable` in `public/_headers`: one billed request
  per browser per version. `/settings` and `/help` load it; `/programs` gets an inline loader (`HANDOFF_LOADER`,
  appended by `rpzMenu` with the flag on) that loads it only when the address has `#pz=`. The cached pages are unchanged
  for everyone else.
- **Handoff:** the hash is moved to `sessionStorage.rpzPz` at once (address cleaned); it stays until the sync goes
  through, a refusal (4xx other than 401/409/429), or a damaged link. Signed out → "Sign in" card to `/settings#account`;
  not joined → Account; `/me` failing with a profile still syncs (the profile decides). Before the first sync that would set `peloton_user_id`, a one-tap "Sync from Peloton account
  X?" (anyone can link to the page). Whole history asked when the rider never synced, a shown challenge owes one, a
  refreshed challenge needs older rides, or Rides Sync's `from` is after the last sync (`lastSync`, not
  `lastRideAt`, which counts matched rides only).
- **Parts:** at most 500 rides and 100 KB a part, each with an explicit `full`, `from` and the Peloton id and name;
  stops at the first error; per-challenge counts merged across parts, the later part winning.
- **↻:** tap (touch: lift within 500 ms and 12 px; mouse: click) syncs a workouts file (first time on a page other
  than Settings: opens Settings › Syncing); hold 500 ms or right-click opens Settings › Syncing.
- **Settings:** three `<details name="rpz-set">` sections, one open at a time, a summary line each and a `?` to its
  Help topic: Syncing (`h-rides`), Classes (`h-progress`), Account (`h-start`); `#syncing`, `#classes`, `#account`
  open one; signed out or not joined opens Account. Classes switches are per device (`localStorage.rpzPrefs`:
  retired, programs, tips, background, celebrate); they take effect on C2's pages.
- **Help:** `h-new`, `h-start`, `h-rides` (per-device blocks, the rider's first, the rest under "Another device?"),
  `h-progress`, `h-data`, `h-wrong`; search over text and `data-k`. **Privacy** rewritten for RPZ (dated Dec 11).
- **Left for later:** Rides Sync constants (`RIDES_SYNC_SHORTCUT`, `_BOOKMARK`, version 8) → E; Buddies, Graphs,
  Strava outcomes (`#rpz=strava-*`) and Help H4-H6 → D; Program and Challenges pages, forwarding to the last viewed
  page → C2.

### MR C2 as built (progress pages; `claude/rpz-c2-progress-pages`, 6 commits on main dd4f3a45, rebased Dec 12; MR !63 opened Dec 12)
- **Rebased Dec 12** after !61 merged: 876f4f53 (6 findings), 15908df2 (0006, `?program=`), 412dbafa (pages),
  d714af2d (the re-review's rest; `SYNC_MAX_*` now in `src/rpz/sync-limits.ts`), 415a86e9 (`/challenges` measure
  scenarios), 87f98d4f (failure tests). Commit ids below are pre-rebase.
- **Commits:** caa71e0c the 6 non-blocking !61 findings (each with a test); 8de37afa migration 0006 and
  `GET /profile?program=`; 337abf6f the pages, review fixes, README, Help, Privacy. If Sean squashes !61, rebase.
- **New route shapes:** `GET /profile?program=<friendlyName>` and `GET /profile?challengePage=<id>` → `{profile}` or
  `{profile, challengeId, progress}` (progress as `/progress/:id?retired=1`), one round trip, followed or not; no
  `progress` when nothing Active matches or the rider hasn't joined. Bad name (0 or 100+ characters, control
  characters), bad id, or either with `challenge`, `progress` or the other: 400, no round trip. Profile challenges
  gain `sitePage` (`""` when unlinked); progress `challenge` gains `sitePage`.
- **Program page** (`/program/:friendlyName`), flag on only; flag off is byte for byte as before (Sean's parity
  tests). Navbar with ☰; head loader (`PROGRAM_LOADER`, `src/rpz/assets.ts`) loads rpz.js for a browser with
  `rpzName` or a handoff, and holds the space (`html.rpz-in`, compact header) only on pages listed in `rpzPages`
  (the profile's `sitePage`s, written by the script); `onerror` lets it go. Page data in
  `<script type="application/json" id="rpz-page">`: `{page, next, rides:[{n,id,d,w,t,m,i,a,g,z,notes}]}`. A
  guarded second `DB` trip (`programZonesQuery`) for the zone strips; failure → no strips, still 200. Option B:
  card, calendar (✓ ✓² gray ✓ ↺ 🔥, ✓ week, today's ring, strips, Zones switch), pane (Next ride first, Back to the
  next ride), lists (Ridden/Aired, Show done), Graph and Timer to `/ride/:id[/timer]`, Peloton link; ✓ Mark done /
  Undo mark buttons (`POST /manual`) on unridden classes. Split view from 900 px or a sideways phone ≥ 640 px.
  `html.rpz-b` hides Sean's Next Ride card and schedule once progress is drawn.
- **Challenges pages:** `/challenges` (Active library challenges, class counts; `page` cache, RPZ_DB then DB) and
  `/challenges/:id` (classes newest first without retired or Other, strips and mini graphs from a guarded third trip,
  `degraded` → not cached; `page` cache; a Program with `site_program` → 302 to its page; unknown/Retired/bad id →
  404). Signed in: card + list, marks, hand marks; no calendar. ☰ gains "Challenges" after Programs.
- **Forwarding:** a page with progress stores `rpzLastPage`; `/programs` with a handoff goes there
  (`location.replace`), and the page syncs after its progress loads, then reloads it. Stays on `/programs` when the
  tab can't keep the rides (`memPz`) or the last forward never reached a page that ran the script (`rpzFwd` still
  set), which also drops `rpzLastPage`. A page no challenge links to clears it.
- **Settings › Classes switches applied** (retired, programs, tips, background); celebrate stays the sync's.
- **`measure:rows`:** `EXTRA_TRIPS` (the guarded later batches) beside Sean's core `SCENARIOS`, checked against the
  pages by `test/rpz-progress-pages.test.ts`; RPZ scenarios for `?program=` and `?challengePage=`.
- **For the MR text (Jim's go):** `/code-review high` found 9 (3 important: a stuck handoff after a gone page, a
  class listed twice counted twice, the join prompt on unlinked pages); all fixed with tests. `/security-review`
  couldn't run (cwd not a repo); hand pass found nothing (every inserted string `esc()`, ids `encodeURIComponent`,
  `scriptJson`, forwarding limited to `/program/…` and `/challenges/<id>`). Breaks: 81 of 81 caught (12 on the
  findings, 69 on the rest; first pass missed 9, each now tested). No outside service is called: no failure table
  rows beyond D1 (guarded trips covered above). README cache table now also lists `/settings`, `/help`, `/privacy`.
- **Left for later:** Graph ⚡ and buddies on these pages → D; "My programs" ☰ item and the pinned program → G;
  `site_program` values → E (data move) and F.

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
