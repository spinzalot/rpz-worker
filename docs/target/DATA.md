# Target system: data (Sean's worker)

How the beta's tables and identities map onto Sean's `RPZ_DB`, the data rules his reviews set, and the buddies
snapshot as built. **Sean's repo is the source of truth** (code, README, `migrations-rpz/`); this file describes
interfaces only. Never copy his code here, and never write his repo's address or owner (it is in the RPZ Challenges
environment's description). How to work in his repo and which sections each MR reads: MERGE.md ("Working in Sean's
repo", "Target docs: reading map"). Why it is this way: docs/DECISIONS.md. Section numbers (§1-§6) are kept from the
old SOURDOUGH.md, so older references still find them.

**Read by section, not whole.**

Contents: §2 Data: tables and identity · §4 Buddies snapshot as built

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
- **C2 (Dec 11): `challenges.site_program`** (`migrations-rpz/0006_challenges_site_program.sql`), nullable TEXT, no
  index, not UNIQUE: the friendly name of the Program page a challenge belongs to (`/program/<name>`). Two Active
  rows naming one page: the first by id wins. **The data move (E) sets it for each Program** (P25 → `rpz-25` and so
  on, checked against Sean's `custom_program.friendly_name`); library challenges stay null. Production needs 0006
  before `RPZ_SIGNIN` is on: the profile reads it.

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
