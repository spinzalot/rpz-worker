# Beta system: architecture and behaviour

The reference for the **current beta** (spinzalot.github.io/redditpz + rpz-worker): how it fits together, where
code lives, the D1 schema, the API, and how each feature behaves. The beta is frozen from Dec 11 (fixes only); this
file is also what merge MRs A-E port from. Rules for every task are in CLAUDE.md; deploys, secrets and the Rides
Sync release steps in docs/beta/OPERATIONS.md; Sean's side in docs/target/ (ROUTES.md, DATA.md, COSTS.md).

**Read by section** (grep the heading). Contents: How the pieces fit · Repo layout · Database schema · API ·
How features behave (Sync, Rides Sync, Saved power, Synced from Peloton, Hand marks, Strava, Max HR, Progress page
switches, Group ride, iPhone links) · Cost notes

## How the pieces fit

- The page (`index.html` on GitHub Pages) calls the Worker cross-origin: `POST /rpz/api` with `{action, token, …}`
  (allowed by `ALLOWED_ORIGINS`). The Worker (Hono + Kysely) reads and writes D1 `rpz`, one round trip per request.
- Rides come in through **Rides Sync** (`tools/peloton-sync.js`, run as a bookmarklet or as the "Rides Sync" Apple
  Shortcut): it reads Peloton's API in the rider's browser on Peloton's site, then opens the page, which sends the
  rides with `sync`. A Peloton workouts CSV file is the fallback.
- Rides Sync asks `GET /rpz/api/power-on` whether to read power for this rider (CORS: Peloton).
- `image` proxies Sean's class PNG; Strava activity streams come through Strava OAuth (`strava.ts`).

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

Also from the old README: `auth.ts` checks Google sign-in tokens against Google's public keys (cached); every
request path's test asserts one round trip, and bad input gets 400 with none.

redditpz (front end): `index.html` (whole app: HTML, CSS, JS in one file, ~3,600 lines),
`help.html` (Help topics + What's new), `privacy.html`, `tools/peloton-sync.js` (Rides Sync source, run both
as the bookmarklet and as the "Rides Sync" Apple Shortcut: `tools/build-bookmarklet.sh` writes the bookmarklet
into `index.html`, `tools/build-shortcut.sh` writes `tools/rides-sync-shortcut.txt`, the code pasted into the
Shortcut's one "Run JavaScript on Webpage" action), `tools/timer-sync.js`
(timer `#at=` bookmarklet, staging), `strava/` (brand assets), `zones.json`, `notes.json`.
Its own CLAUDE.md holds the front-end rules (Help/Privacy/What's new, conventions, tests).

**Finding things in index.html** (~3,700 lines; grep the name, never read the file whole): `api()` and
`showError()` near the top; `toggleManual()`, `toggleManualClass()`, `setManual()` (hand marks); `loadRide()`,
`rideClockHtml()`, `renderRide()` (Saturday ride card); `syncFile()`, `slimWorkouts()` (sync);
`celebrate()`; `toast()`; `RIDES_SYNC_VERSION`; `CARD_KEYS` (Progress page switches); `vchk()` and `esc()` at
the end.

## Database schema

D1 database `rpz`.

| Table | Key | Holds |
|---|---|---|
| `challenges` | `id` (`P29`, `CW-PZ`, `PZ60Plus`) | name, kind (`Program`/`Library`), count window, status, `library_refreshed_on`, `hidden_by_default` |
| `classes` | (`challenge_id`, `peloton_class_id`) | `class_key`, title, instructor, length, type, `air_epoch`, week/slot (programs), retired, `added_on`, seq |
| `type_rules` | `ord` | title-substring → type (PZ, PZE, PZMax…) |
| `riders` | `rider_id` (`google:<sub>` / `discord:<id>`) | Peloton username, visibility, challenge view, `last_sync_on`, `power_save`, `full_owed`, `peloton_user_id` (unique when set), `verified_on` |
| `identities` | (`provider`, `subject`) | sign-in methods → `rider_id` |
| `completions` | (`rider_id`, `ridden_at`) | matched rides only: `class_key`, source |
| `manual` | (`rider_id`, `challenge_id`, `peloton_class_id`) | hand marks (gray ✓): program days and library classes |
| `friends` | (`rider_id`, `friend_id`) | one-way friend lists |
| `group_rsvps` | (`event_id`, `rider_id`) | Saturday ride In/Maybe/Out |
| `strava_links` | `rider_id` | Strava tokens (Jim's app: 999 athletes) |
| `power_traces` | (`rider_id`, `workout_id`) | last 5 rides' watts/HR/cadence, FTP, title |
| `feedback` | `id` | rider notes |
| `admins`, `admin_riders` | email / rider_id | who is admin |
| `usage_daily`, `usage_riders`, `usage_cf` | day | usage meter + imported Cloudflare totals |

Indexes that matter: `classes_by_key`, `classes_by_added`, `classes_by_air`, `classes_by_week`,
`completions_by_key (class_key, rider_id)`, `riders_by_username`, `riders_by_peloton_id` (unique, partial). **class_key** =
`snap30min(air_epoch)|length|lowercased title` (see match.ts).

**Migrations:** add `migrations/NNNN_name.sql`; Workers Builds applies on deploy. Data changes
(adding classes) are migrations too: `INSERT OR IGNORE … WHERE EXISTS (challenge)`, set
`added_on`, bump `library_refreshed_on` (see 0015, 0019). Test SQL on a local sqlite copy first.

## API

- `GET /power-on?u=<peloton user>&pid=<peloton id>` → `{on}`: Rides Sync asks whether to read power (CORS: Peloton);
  by Peloton id first, username for older Rides Sync.
- `POST /` with `{action, token, …}` → `{ok, data | error, ms}`. Actions must be in `ACTIONS`:
  - Session: `signin`, `link`, `unlink`, `boot` (profile + challenge + progress in one), `me`
  - Progress: `progress`, `buddies`, `sync`, `toggleManual`, `challengeView`, `join`, `settings`
    (`sync` takes optional `pelotonUserId` + `pelotonUsername` from Rides Sync, a pair or neither, and answers `verify`)
  - Friends: `friendSearch`, `friendAdd`, `friendRemove`
  - Group ride: `groupRide`, `groupRsvp`
  - Graphs: `image` (proxies Sean's PNG), `power`, `recentRides`, `rideTraces`, `stravaConnect`,
    `stravaDisconnect`, `powerSave`, `savePower`, `powerTrace`
  - Feedback: `feedback`; admin: `adminList`, `adminUsage`, `adminCfImport`, `adminFeedback`,
    `adminFeedbackDelete`

## How features behave

### Sync
- **Full sync only when needed:** `addedAirFrom` per challenge + `riders.full_owed`; hidden
  challenges never ask; one full sync clears all.
- **Ordinary sync ≤150 rides reads only nearby classes** (`classes_by_air`); bigger = full read.
- **Peloton API is unofficial**: retries 5xx/429, rescue paging around broken workouts.
- Smart full sync asks only for shown challenges with older added classes; efficient reads came with indexes
  0016/0017 (an ordinary sync reads about 100 rows).

### Rides Sync
- Reads Peloton's API with retries and rescue paging; sends `&v=` so the page can tell an old bookmark or Shortcut
  to update (`VERSION` in peloton-sync.js vs `RIDES_SYNC_VERSION` in index.html). Release steps and the current
  version: docs/beta/OPERATIONS.md "Releasing Rides Sync".

### Saved power
- **Peloton's `performance_graph?every_n=5` is not a 5 s average** (one 45-min ride: 258 W / 696 kJ vs Peloton's
  246 W / 663 kJ). Rides Sync (v6, Dec 7) reads `every_n=1` and averages each 5 s block itself (second t goes in
  reading floor((t-1)/5)); totals match Peloton within 1 kJ. `power_traces` stays step 5, ≤5 rows per rider.
- The first v6 sync resent the newest 5 rides and replaced the old rows; saved-ride graphs show average RPM and HR.
  Settings › Graphs shows Peloton ✓ · Strava off and a one-line saved-rides summary.

### Synced from Peloton
- **Synced from Peloton (blue check; Dec 9, Sean's rules Dec 10):** Rides Sync sends `&u=` + `&pid=` (Peloton `/api/me`
  id, 32 hex); the page passes them with `sync`. First sync whose name matches (case ignored) stores `peloton_user_id`,
  `verified_on` and Peloton's casing; same id + new name = rename unless another account holds it (kept, `verify.notice`
  says so). An id another account holds moves to the newer sync (that account loses id and check; a shared id only
  suggests linking, which needs a sign-in to both). Refused before any write: a name mismatch on an account not yet
  synced, or a synced account's rides from another id. The page compares a synced rider's rides by id (not name), and
  doesn't skip a sync as "nothing new" while the check is due. CSV syncs give no check. `/power-on?u=&pid=` looks up
  by id first, then username (skipping accounts synced from another id). Lists carry `verified` (friends, buddies
  `riders`, group-ride `rsvps`; `friendSearch` adds `verified: [names]` beside its plain `results`); `me.rider` has
  `verified`, `verifiedOn`, `pelotonUserId` (own only). Wording to riders: "synced from this Peloton account", never
  "verified". Cost: two index seeks, ~3 rows read more than a file sync; one extra write only when taking a shared
  id. Blue check = `.vchk`/`vchk()` in index.html.
- Settings › Account shows the rider's own status ("Synced from Peloton account <name>", or "Sync with Rides Sync
  to show this"). Tests: worker `test/rpz/verify.test.ts`, browser `tests/verified.py`. Migration 0022.
- Why it works this way (forged syncs, lock-out): docs/DECISIONS.md Dec 9 and Dec 10.

### Hand marks, Strava, Max HR
- **Strava**: Jim's Strava app allows 999 athletes (raised Dec 2026); never show riders a limit or a number. At 900
  connects, ask Strava for more. Connect is open to every rider since Dec 11 (redditpz 6e023a3): no gate in the page
  and no cap in the worker. A refused token call never passes Strava's words on (strava.ts token(), Dec 11):
  connect → "Strava couldn't connect right now. Try again later."; refresh → "Strava couldn't sign you in right now…".
  App rate limits (shared by all riders; noted Dec 8): overall 600 / 15 min, 6,000 / day; reads (GETs) 300 / 15 min,
  3,000 / day. Cost in reads: Graph ⚡ from a class = 2 (activity search + streams); Recent rides = 1 per page of 10,
  graphing one = 1; Connect = 1. Token refreshes and deauthorize are POSTs (overall only). Saved Peloton power is used
  first and costs none; the page caches each graph for the session. A 429 shows "Strava is busy… try again in 15
  minutes".
- **Max HR** comes from Peloton via `&mhr=` (device-only); field names `customized_max_heart_rate` /
  `default_max_heart_rate` (confirmed live Dec 11). Stored per device (`rpzMaxHr`, `rpzMaxHrFrom` peloton/me); a typed
  Max wins. The FTP and Max boxes save only in-range values (FTP 50-600, Max 120-230) and an empty box clears the
  stored one, so the ride's FTP or Peloton's Max comes back (redditpz ffaec75; it used to save each keystroke).
- **Hand marks (gray ✓):** one `toggleManual` for both kinds. Programs: long-press a grid day (`toggleManual(week, slot)`).
  Library: the circle before each class in a list, or long-press its title (`toggleManualClass(id)`); both go through
  `setManual()` (optimistic, celebrates, rolls back). Ride-matched (green) classes can't be marked. Other riders'
  marks reach buddies through the 5-minute shared cache, like their rides.

### Progress page switches
- Settings › Progress page (Dec 8): hide the Saturday ride card and/or the 📈 Recent rides button, both on by
  default, kept per device (localStorage `rpzShowRide`/`rpzShowRecent`); a hidden card isn't fetched, a `?ride=`
  link still opens it.

### Group ride
- Countdown, In/Maybe/Out, lavender Start → class timer, confetti, #ride-chatter; `?ridedemo=N` shows a demo card.

### iPhone links
- **iPhone:** links to members.onepeloton.com open the Peloton app; full sync uses "Copy the link".

## Cost notes

Moved from the old README; measured during the port (Nov-Dec 2026) and not rechecked since.

## Cost notes (miss path; everything here is per-rider and never cached)

- **boot / me / progress / buddies:** one round trip each (boot: two only when the remembered
  challenge is gone). Progress reads one challenge's classes plus my rides of them, one
  `(class_key, rider_id)` index seek per class, so it grows with the challenge, not with my history
  (no `ORDER BY` on that read: sorting in SQL made it walk all my rides). Program weeks are one seek
  per program (`classes_by_week`). Buddies also reads everyone's rides of that challenge's keys
  (the one read that grows with riders x classes).
- **sync:** two round trips (read, then one transaction that writes, reads back the profile, and
  counts only the challenges the new rides touched). It also keeps `riders.full_owed`: challenges whose
  added classes aired before what an ordinary sync covered (the app sends `full` and `from`); a full sync
  clears it, and the app asks only when the rider shows one of them. An ordinary sync (up to 150 cycling rides; the
  bookmark sends a week before the newest stored ride) reads only classes that aired within 2.5 days
  of the file's classes (`classes_by_air`) and my stored rides from the file's first ride on.
  Measured at scale (12 challenges x 300 classes, 300 riders x 2,000 rides, one rider with 7,900):
  5 rides read 108 rows in about 4 ms locally (was 17,600 rows, 58 ms); 40 rides, 353 rows. A full
  sync (7,900 rides) still reads every active class and my whole history, about 15,000 rows and
  100 ms locally: rare, and asked for only when an added class aired before the rider's recent rides.
- **join, challengeView, toggleManual:** two round trips (check, then write). **settings, friendAdd,
  friendRemove, friendSearch:** one. Friend search scans the short riders table with `LIKE`
  (hundreds of rows, bounded by `LIMIT 20`).
- **image:** no D1 work; one fetch of the PNG from cdn.sourdoughrides.com (goes away if that site
  allows other sites to read it).
- Writes: only new rides (`INSERT ... ON CONFLICT DO NOTHING` on the ride's primary key) and the
  rider's last-sync time.

