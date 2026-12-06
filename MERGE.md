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
| `completions` | — | **new** | Row count for carry-over (~?k rows) |
| `manual`, `friends`, `group_rsvps` | — | **new** | — |
| (cache) | — | **new `buddies_snapshot`**: one row per challenge, JSON "who still needs which class" + `built_at`; replaces the 5-min cache (see Buddies below) | Row size at hundreds of riders (D1 row ≤ 2 MB) |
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

## Data migration

1. Export from `rpz` (`wrangler d1 export rpz --remote`) on cutover day, after freezing writes
   (feature flag / read-only banner on the beta).
2. Transform (script, in this repo `scripts/merge-export.*`): build rider_id→account_id (UUID) via
   Sean's `identities`, rewrite it in every rider table (both columns of `friends`), drop email, drop
   usage/admin/feedback tables.
3. Import into Sean's `RPZ_DB` staging, verify counts and spot-check 3 riders' progress, then prod.
- **Rollback:** keep the beta running read-only for 2 weeks; if the merged site fails, switch the
  beta back to read-write and point riders back (no data written on Sean's side is lost: re-export).

## Phases

### 1. Schema/migrations (Sean's `migrations-rpz/`)
- [x] Agree table names/keys with Sean (table mapping above; Dec 6)
- [ ] Write migrations for rider tables + indexes (copy ours, renamed, keyed by account_id), incl.
      profile table (ON DELETE CASCADE), `power_traces`, `buddies_snapshot`
- [ ] Cost arithmetic for the MR (rows per request, per rider per day)
### 2. Worker API
- [x] Decide route style: one route per action, cookie session (Dec 6)
- [ ] Port api.ts handlers onto Sean's session/accounts; tests in his runner
- [ ] Port match.ts, dates.ts, power.ts, strava.ts, feedback (or drop)
- [ ] CPU check: sync ≤ budget; full sync chunked if needed
### 3. UI
- [x] Mockup agreed with Sean (Dec 5; answers in the Decisions log): https://claude.ai/artifact/NVFC4D5j2gurEE73gvX1oM
- [ ] Program/Challenge pages in Sean's menu, built to that mockup with **Option B** on the right
- [ ] Progress grid, buddies, group ride card, Graph ⚡ overlay, settings sections
- [ ] Help/Privacy merged into Sean's /help and /privacy (privacy covers everything stored)
- [ ] Rides Sync bookmarklet pointing at sourdoughrides.com
### 4. Data move
- [ ] Export/transform script + dry run on staging
- [ ] Count and spot-check
### 5. Cutover
- [ ] Program 30 classes loaded
- [ ] `RPZ_SIGNIN` on in prod
- [ ] Beta read-only + banner pointing to sourdoughrides.com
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

## Open questions
- Buddies snapshot size for big library challenges (estimate in Phase 1 MR).
- Reddit sign-in (deferred): would need Sean's provider CHECK widened.
