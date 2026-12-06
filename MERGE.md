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
| `riders` | `accounts` (account_id, name, created_at) | **map**: rider_id ↔ account_id (both `<provider>:<subject>`); rider columns move to a new `riders`/profile table keyed by account_id | Same id format? Add columns to `accounts` or a separate table? |
| `identities` | `identities` (provider, subject, account_id, name, added_at) | **map**: rider_id→account_id, added_on→added_at | Conflicts if one Google/Discord id already has a Sean account with a different id |
| `challenges`, `classes`, `type_rules` | — (Sean's `custom_program`, `custom_program_rides`, `peloton_rides` in `DB`) | **new** in RPZ_DB first; later derive programs from Sean's tables | Where should class lists live long term? Library challenges as filter definitions? |
| `completions` | — | **new** | Row count for carry-over (~?k rows) |
| `manual`, `friends`, `group_rsvps` | — | **new** | — |
| `power_traces` | — | **new** | Sean OK storing HR (health data)? |
| `strava_links` | — | **new** | Whose Strava app (Jim's, client 298650)? |
| `feedback` | `contact_message` (DB, Sean's contact form) | **route to one shared place** both Jim and Sean can read | Which: Sean's contact form + admin view, or a shared Discord channel? |
| `admins`, `admin_riders` | Cloudflare Access on `/admin` | **replace with Sean's roles**; Jim keeps visibility of sign-ups by method, sign-up dates, Strava counts | When will Sean's roles exist? Jim's role? |
| `usage_*` | Sean's own usage tracking | **offer, Sean decides**: he owns and maintains usage on his site | Does he want the per-action meter or the Cloudflare import? |

## Route mapping

| Ours (`POST /rpz/api` `{action}`) | Theirs | Conflict? |
|---|---|---|
| `signin`, `link`, `unlink`, `me` | `POST /rpz/api/signin/google`, `/link/google`, `GET /discord/start`, `/discord/callback`, `POST /unlink`, `/signout`, `/delete`, `GET /me` (REST, session cookie?) | **Yes**: use Sean's auth; drop ours. Our token-in-body sessions vs his sessions: question |
| `boot`, `progress`, `buddies`, `sync`, `toggleManual`, `challengeView`, `join`, `settings`, friends, group ride, graphs, power, feedback | none | Add as REST routes under `/rpz/api/…` (e.g. `GET /rpz/api/progress/:id`, `POST /rpz/api/sync`)? Or keep one action endpoint? Question for Sean |
| `GET /power-on` | none | Keep; CORS to members.onepeloton.com needs Sean's OK |
| `image` (PNG proxy) | Sean's CDN | **Drop**: same origin after merge |
| admin actions | `/admin/*` (Cloudflare Access) | Move to `/admin` pages |

## Auth and identity

- Both sides: Google + Discord, one account with several identities, no email kept (ours has email
  for pre-Nov-2026 accounts: drop on migration).
- Shared sign-in apps (Discord team, Google project with Sean as co-owner) → subjects match.
- Rule: carry an account over when its (provider, subject) has no Sean account yet; if it has one,
  attach our rider data to Sean's account_id. Question: how many already signed up on staging?

## Data migration

1. Export from `rpz` (`wrangler d1 export rpz --remote`) on cutover day, after freezing writes
   (feature flag / read-only banner on the beta).
2. Transform (script, in this repo `scripts/merge-export.*`): rider_id→account_id, drop email,
   drop usage/admin tables.
3. Import into Sean's `RPZ_DB` staging, verify counts and spot-check 3 riders' progress, then prod.
- **Rollback:** keep the beta running read-only for 2 weeks; if the merged site fails, switch the
  beta back to read-write and point riders back (no data written on Sean's side is lost: re-export).

## Phases

### 1. Schema/migrations (Sean's `migrations-rpz/`)
- [ ] Agree table names/keys with Sean (table mapping above)
- [ ] Write migrations for rider tables + indexes (copy ours, renamed)
- [ ] Cost arithmetic for the MR (rows per request, per rider per day)
### 2. Worker API
- [ ] Decide route style (REST vs action endpoint)
- [ ] Port api.ts handlers onto Sean's session/accounts; tests in his runner
- [ ] Port match.ts, dates.ts, power.ts, strava.ts, feedback (or drop)
- [ ] CPU check: sync ≤ budget; full sync chunked if needed
### 3. UI
- [x] Mockup agreed with Sean (Dec 5; answers in the Decisions log): https://claude.ai/artifact/NVFC4D5j2gurEE73gvX1oM
- [ ] Program/Challenge pages in Sean's menu, built to that mockup with **Option B** on the right
- [ ] Progress grid, buddies, group ride card, Graph ⚡ overlay, settings sections
- [ ] Help/Privacy merged into Sean's /help and /privacy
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

## Open questions
- Route style: REST per resource or one action endpoint? Sean mentioned moving `/rpz/api` (and admin endpoints to `/admin/api`): where?
- Session: Sean's cookie session for all rider routes? (ours: token in body)
- Where do challenge/class lists live: RPZ_DB tables, or derived from Sean's DB?
- Feedback: one shared place (Sean's contact form with an admin view both can read, or a Discord channel)?
- Strava app ownership and the 10-athlete limit after the merge.
- `/power-on` CORS endpoint and storing heart rate: OK with Sean?
- Buddies cache: in-memory only (Sean rejected the Cache API)?
- Usage: does Sean want our per-action meter or Cloudflare import code?
- Roles on Sean's side: when, and what Jim's admin role can see/do (sign-ups, Strava counts, adding classes, feedback)?
