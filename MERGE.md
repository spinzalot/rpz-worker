# Merge program: RPZ Challenges → sourdoughrides.com

How the beta moves into Sean's sourdoughrides.com: the goal, how we work in his repo, where each phase stands, and
the plan for the phases still to come. The target system itself is in docs/target/: ROUTES.md (at a glance, route mapping,
response shapes, Synced from Peloton), DATA.md (tables, identity, buddies snapshot), COSTS.md (figures); decisions and their reasons in docs/DECISIONS.md; the
phase-by-phase record in docs/HISTORY.md; dates and sizes in FEATURES.md "Merge schedule"; today's state in
ACTIVE_WORK.md.

Sean's repo rules (worker/AGENTS.md) apply to every MR: cost arithmetic in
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
  rollback window. **Except the RPZ Planner** (docs/planner/PLANNER.md): it lives in rpz-worker and signs in
  through `/rpz/api`, so keep the Worker, its sign-in and `RPZ_ENABLED` on until the planner moves to
  sourdoughrides (FEATURES.md 13c).

## Working in Sean's repo

- **Before any MR text:** run `/mr-ready` (`.claude/skills/mr-ready/`): reviewer pass, failure table, break every
  condition, check every claim, outside-service checklist. Why: !60 (docs/DECISIONS.md, Dec 11).
- **Sean's code**: don't share outside his repo without asking; his AGENTS.md rules apply to MRs.
- **Sean's repo** is private: never write its address or owner in this public repo. Cloud sessions find where it
  is and how to reach it (GitLab API, not git) in the RPZ Challenges environment's description (get_environment). Work only
  in its `worker/`; its CI is Cloudflare Workers Builds (`check` + `test:all` on every branch push), and builds report to GitLab
  again as "Workers Builds: staging" (seen on !57 Dec 9, and on !60 and `main` Dec 10, both success). Still, before
  pushing: download its `worker/`, run `npm ci` (Greenflagged), `npm run check` and `npm run test:all`, and push with
  the commits API only after they pass.
- **MR text and commits for Sean's repo (his !55 review):** no Claude session link (Co-Authored-By only); findings
  first, short bullets; every claim that a test pins something is checked by breaking that thing and seeing the
  test fail; only figures he can rerun from his repo (`measure:rows`, or a script shown in the MR).
- **Checking staging:** a green build is not a working deploy, so check staging itself (for example
  `GET /rpz/api/power-on?u=test` answers `{"on":false}` when the route, the `RPZ_SIGNIN` flag and RPZ_DB's rider
  tables are there) or Cloudflare's Deployments page. Its Cloudflare preview builds have shown Failed more than once
  (08baeb36, cf9e0a0) without blocking a merge.
- **A migration in `migrations-rpz/` that adds, retires or changes a challenge's classes must delete that
  challenge's `buddies_snapshot` row** (docs/target/DATA.md §4).
- Merge cost figures for routes on Sean's worker: in his `worker/`, `npm run measure:rows -- --rpz [--riders 50,300,1000]
  [--only <text>] [--plan] [--sql "…"]` seeds a throwaway local RPZ_DB per rider count and prints rows read/written and
  plans for every RPZ route (scenarios in `scripts/lib/measure-rpz.ts`, pinned by `test/measure-rpz.test.ts`; ~30 s).
  Draft SQL before a route exists: `node scripts/measure-rpz-db.mjs --worker <Sean's worker dir> --riders N --rides R
  [--plan]` (this repo; also prints the buddies snapshot size; needs `npm ci` in Sean's worker first).
- Port check: `node --experimental-strip-types scripts/compare-match-port.ts <Sean's worker dir> [files]` compares this
  repo's match.ts/dates.ts with the merged copies on random input (exit 1 on any difference). Rerun after editing either.

## Target docs: reading map

docs/target/ is read by section, never whole. Sections keep the old SOURDOUGH.md numbers.

| MR | Read |
|---|---|
| A Synced from Peloton | ROUTES §1, §3 (sync, friends), §5; COSTS §6 |
| B Strava | ROUTES §1, §3 (route mapping, conventions); DATA §2 (`strava_links`, encryption); COSTS §6 |
| C1, C2 Front end, core | ROUTES §3 (2a shapes, Synced from Peloton as built, MR C1 as built), "Phases to come" below |
| D Social, graphs | ROUTES §3 (2b shapes, follow-ups, picker, Synced from Peloton, Strava as built); DATA §4; "Strava test on staging" below |
| E User migration | DATA §2, §4; ROUTES §3 (Synced from Peloton and Strava as built: columns, `sealToken`), §5 |
| F Program 30 | DATA §4 (the snapshot delete rule) |

## Merge board

A private page for Jim: https://claude.ai/artifact/MST2qu1tkTdJvVbuTS4xk6 (slug
`a58468fc-74cd-4c3f-bbb4-8b4f22d12fc7`). It shows the A-G timeline by state, what waits on Jim and on others, the
MRs with GitLab links, and the Claude sessions with their open questions. It links to Sean's repo, so it stays
private (never copy its data into these public repos). Shared with **Sean** as an invited guest (Jim, Dec 11): the
only person outside Jim who may open it, so an edit's "outside guests" notice is expected; anyone else is not.
- **Data:** the page's `<script type="application/json" id="data">` block; the HTML and script never change on a
  refresh. States: `done` (merged), `review` (MR open), `active` (being built), `blocked` (waits on Jim), `later`.
- **Daily refresh:** scheduled task "RPZ merge board daily refresh", 4:04am Central. It wakes the session that built
  the board (session_01PV8gH6YVVjWi3prMX97J1n), because a fresh session has no rpz-worker clone, no session list
  and no edit_version (tested Dec 11). It reads GitLab MRs and issues, ACTIVE_WORK.md and FEATURES.md on main, and
  the session list, then rewrites only the data block. Edit or pause it at claude.ai/code/routines.
- **End of session (CLAUDE.md step 6):** when an MR, blocker or session question changed, do the same refresh by
  hand: read_artifact, change only the data block, edit_version.

## Phase status

| Phase | Holds | State | Details |
|---|---|---|---|
| 1 Schema | Rider tables in `RPZ_DB` (`migrations-rpz/0003_challenges.sql`, `0004_riders.sql`) | **!53 merged Dec 7** with Sean's review changes | DATA §2; `merge/mr-01-rider-tables.md` |
| 2a Rider routes | Profile, join, settings, challenge view, progress, sync in 500-ride parts, hand marks, saved power, `/power-on` | **!54 merged Dec 8** (bdb1e4de), live on staging | ROUTES §3; `merge/mr-02a-rider-routes.md` |
| 2a follow-up | RPZ scenarios in `npm run measure:rows` | **!55 merged Dec 8** (2d6cf035) | COSTS §6; `merge/mr-02a1-rpz-measure-rows.md` |
| 2b Social | Buddies (entry updates), friends, group ride | **!56 merged Dec 9** (cb362faf) | ROUTES §3, DATA §4; `merge/mr-02b-buddies-friends-group-ride.md` |
| 2b follow-ups | Snapshot size guard, RSVP retention, friend picker | **!57 merged Dec 9** (9008c0f7) | ROUTES §3; `merge/mr-02c-2b-followups.md` |
| A (2c-2) | Synced from Peloton (server) | **!59 merged Dec 10** (37c53812) | ROUTES §3, §5; `merge/mr-2c2-synced-from-peloton.md` |
| B (2c) | Strava Connect + port checklist | **!60 merged Dec 11** (40a1d971) with Sean's fix 1a24774a; follow-ups in his issue #61 | ROUTES §3; `merge/mr-2c-strava.md`; port checklist below |
| C1 (3a part 1) | Shared script, Settings, sync in parts, handoff, Help, Privacy | **Built Dec 11** on `claude/rpz-c1-front-end-core` (b4ed7bfb); **MR !61 opened Dec 11**; Sean's review Dec 11: 2 blockers (reload after a failed handoff can't retry; an unverified link can store a forged Peloton id) fixed by Sean in 79ea945d; non-blocking left: file-sync cutoff from the newest ride sent, corrupt payload `final`, permanent 409s not kept, `PART_CHARS` in UTF-8 bytes, `sessionStorage` failure message, failed profile shows sign-in; text in `merge/mr-c1-front-end-core.md` | ROUTES "MR C1 as built" |
| C2, D (3a part 2, 3b) | Progress pages; social, graphs | Scheduled Dec 13-17 | Below |
| E | User migration | Scheduled Dec 18-20 | Below; "Data migration" |
| F, G | Program 30 classes; polish | Scheduled ~Dec 28; Dec 21-Jan 3 | FEATURES.md |

Each phase's full record (branches, commits, Sean's fix-ups, issues): docs/HISTORY.md "Merge timeline".

## Phases to come

### Strava test on staging (Jim, Dec 11): before Dec 20
No test app: a new Strava developer app needs a second, paid Strava account. Staging uses **Jim's app** (298650)
for a short test window instead (docs/DECISIONS.md Dec 11).
- [ ] Sean sets **staging only**: `STRAVA_CLIENT_ID` = 298650 (`[vars]`), and the secrets `STRAVA_CLIENT_SECRET`
      (Jim's app's, sent privately) and `STRAVA_TOKEN_KEY` (Sean generates it; staging-only, never production's). No code change: !60 builds the
      redirect from `APP_BASE_URL` or the request's origin (`baseUrl` in `src/rpz/api.ts`).
- [ ] Test window (once Sean confirms staging is set; with D's UI, or at the latest in E's staging dry run): Jim sets the app's Authorization Callback
      Domain to the staging host (the RPZ Challenges environment's allowed host), runs the tests, then sets it back
      to `spinzalot.github.io` (the beta's connect returns to its own page, redditpz index.html `APP_URL`).
      During the window new beta connects fail; riders already connected keep working (refresh doesn't use the
      callback).
- [ ] Tests: connect (phone and computer), Graph ⚡ from Strava, Recent rides, a ride's traces, refresh (come back
      after 6 h), cancelled outcome, then disconnect and account delete (revoke at Strava: this also ends the same
      athlete's beta connection, so reconnect in the beta after). `strava-full` stays covered by !60's tests.
- [ ] E's staging dry run refreshes **only Jim's own** carried Strava token, never another rider's (a refresh on
      staging could invalidate the beta's copy).
- Production stays empty until Dec 20, then gets Jim's app with its secret, and the callback domain moves to
  `sourdoughrides.com` for good (carried tokens only refresh under the same app).

### 3. UI (MRs C and D)
- [x] Mockup agreed with Sean (Dec 5; answers in docs/DECISIONS.md): https://claude.ai/artifact/NVFC4D5j2gurEE73gvX1oM
- [ ] Program/Challenge pages in Sean's menu, built to that mockup with **Option B** on the right; library Challenges on
      their own `/challenges` and `/challenges/<id>` pages, no calendar (Jim, Dec 11)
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
- [x] Settings and Help outline (no MR): approved by Jim Dec 11 (Q1-Q7 as suggested; Q8 no Android issues from Foof
      yet). Full page with every beta setting (T1-T23) and the codes below:
      https://claude.ai/artifact/GFJ129TAdrh3XjqpM7A2u7. MR C builds to this outline:
    - **Settings: five sections**, one open at a time, each closed row summing up what's set, a `?` per section
      opening its Help task, "this device only" written in the line itself:
        1. **Syncing** ("Get my rides in"): this device's Rides Sync set-up only (iPhone/iPad Add the Shortcut;
           Android Copy the bookmark + steps; computer drag ⤓), "Another device?" shows the other two; last sync
           (date, new rides, Rides Sync or file); one "Read my whole history" button (iPhone/iPad: copies the link
           for Safari); workouts file backup, "Send full history" reworded "Resend every ride in the file (rarely
           needed)". The beta's separate Sync panel goes; **long-press ↻ opens Settings › Syncing**, tap ↻ still syncs.
        2. **Classes** ("What I see on Progress"): programs and challenges I follow (same chooser as the header
           menu, account); show retired classes I've done (off); show Peloton program rides (on); **Notes on
           classes**: 🧠 Tips, ℹ️ Background (both on; renamed from Recommendations and Info), ⚠️ warnings always on;
           🎉 celebrate (on); 🚴 Saturday ride card (on); 📈 Recent rides (on). All but the chooser per device.
        3. **Buddies and friends**: who can see me (Everyone / Friends / Just me, one line each on what it shows);
           friends (chips with ✕, search to add, blue check shown); Discord ID "so Buddy posts can ping you" with
           the "How do I find it?" steps.
        4. **Graphs** ("My power on ride graphs"): From Peloton "Keep my last 5 rides' power, heart rate and
           cadence" (off; off deletes them; points to Syncing if Rides Sync isn't set up); From Strava connect /
           disconnect (no "pending" text); **FTP and Max heart rate also here** (still per device, same values as
           the graph popup). The popup's HR / RPM / Smooth / Tall / Private switches stay in the popup only.
        5. **Account**: Peloton username + blue check status; sign-in methods; sign out; **Delete my account**
           (revokes Strava); link to /privacy.
      Not in rider Settings: Feedback (Help's last topic: a form posting to the Discord channel, as MR D ports it);
      Admin (its own admin page, MR D).
    - **Help: by task**, each with its hidden search words and "If it doesn't work" lines instead of a
      Troubleshooting topic: H0 What's new (first, one entry per day) · H1 Get started (sign in, Peloton username
      exactly, first sync, RPZ in the ☰ menu, Home Screen) · H2 Get your rides in · H3 Track your progress
      (Programs vs Challenges, choose, tiles, class lists, hand marks, celebrations, notes) · H4 Find ride buddies ·
      H5 Saturday ride · H6 Graphs (incl. Recent rides) · H7 Your data (short, links /privacy, delete account) ·
      H8 Something wrong? (feedback). The beta's Settings, Troubleshooting and Credits topics go.
    - **H2 by device** (Help shows the rider's own device first, the others under "Another device?"):
        - iPhone/iPad, Shortcut only: once, Settings app › Apps › Shortcuts › Advanced › Allow Running Scripts,
          then Add the Rides Sync shortcut (optional: first in Share via Edit Actions); each time, Safari on
          members.onepeloton.com › ☰ (or •••) › Share › Rides Sync (Allow the first time). If it doesn't work:
          Allow Running Scripts; Peloton app opens → copy the link into Safari; file backup via ↻ › Files.
        - Android, Chrome bookmark: once, Copy the bookmark, bookmark any page (⋮ › ☆), ⋮ › Bookmarks › ⋮ › Edit,
          name Rides Sync, paste the URL (or Chrome bookmark sync from a computer); each time, on
          members.onepeloton.com tap the address bar, type Rides Sync, tap the bookmark in the suggestions (the
          bookmarks list doesn't run it on Android). File backup: delete the old file first (⋮ › Downloads), then
          ↻ › Downloads. Keep ↻ on the plain file picker and the finger-lift tap (beta fixes Dec 2-3).
        - Computers: drag ⤓ Rides Sync to the bookmarks bar (Ctrl/⌘+Shift+B), click it on members.onepeloton.com;
          file backup in Chrome/Edge: ask where to save, Replace, allow access "on every visit".
    - **Goes away**: the iPhone/iPad bookmark steps; the "Peloton Download" iPhone Chrome shortcut; "pending
      Strava expansion"; Timer Sync in RPZ; the old Buddies tab and "Beta" labels; the privacy line on pre-November
      emails; "message spinzalot" to delete data (now Account › Delete my account).
- Help, Privacy and What's new on Sean's site follow the rules in redditpz/CLAUDE.md "Keep Help and Privacy in step
  with the app", adapted to his /help and /privacy.

### 4. Data move (MR E)
- [ ] Export/transform script + dry run on staging
- [ ] Count and spot-check
- [ ] **Tester-only opening** (added to E by Jim, Dec 10; plan from Dec 9; dates set by Jim, Dec 11):
    - **Validator gate:** `RPZ_SIGNIN` gains `testers` (between `off` and `on`): rider routes answer only accounts with a
    `tester` (or `admin`) role in `account_roles`, others 409 "not open yet" with nothing written; an invite link
    (`?rpz=<code>`) sets a cookie that shows the RPZ menu and sign-in. Keep the role in the session at sign-in so the
    check costs no read. Jim grants roles by hand. Waves (Jim, Dec 11): **validators on
    production Dec 18-19** behind the `testers` gate (after the trial import; they test Rides Sync v8 and the new
    Shortcut for real), then **everyone on Dec 20** (`RPZ_SIGNIN` on, beta read-only). Ask Sean where the flag lives
    so it can change without a deploy.
    Build the gate to outlast Dec 20: after launch the same role and switch let Jim show new features to a few
    testers ("Open plans": tinkering with testers).
- [ ] **Trial import into production** (added to E by Jim, Dec 10; plan from Dec 9, unchanged):
    - **Validation needs data:** run the phase 4 import as a trial on production RPZ_DB before validators start (all
    beta riders, so buddies aren't empty), then again at cutover for what changed since; rides and hand marks are
    keyed rows, so a second import is harmless.
    So the import must be safe to run twice (insert-or-ignore / upsert on each table's key), which also helps a rollback.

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
- The beta's `RPZ_ENABLED` var (docs/beta/OPERATIONS.md) turns its whole API off: an option when retiring it,
  alongside the planned read-only switch and banner (not decided).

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
- Table mapping, identity rules and Sean's data rules (ISO `added_on`, NOCASE usernames, encrypted Strava tokens,
  no self-friend rows): docs/target/DATA.md §2. Synced-from-Peloton columns: docs/target/ROUTES.md §5.

## Port checklist

**Port checklist: every beta action (Dec 11)** (`ACTIONS` in `src/rpz/api.ts`, plus `GET /power-on`). Ported = on
Sean's worker, merged unless marked B (MR !60, open). Nothing is unaccounted for.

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

## Open plans

### Synced from Peloton: name reclaim (not built: Jim, Dec 11, leave it as built)
**Decided Dec 11:** not built. Sean's site already allows shared names (Dec 7) and the newer Rides Sync sync wins the
Peloton id and the check (Dec 10), so nobody is locked out; the beta is frozen and its data has no duplicates.
Revisit when an admin sees a real case (D's admin view could list names held by more than one account). The plan
below is kept for that day; it was written for the beta, where `join` refused a held name.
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

### Tinkering with testers (after launch; proposal, not agreed: Jim, Dec 11)
Goal: after the merge, Jim tries new features with a small group of beta testers on sourdoughrides.com
(FEATURES.md 17). Rejected: a long-lived preview or tinker branch. A branch build deploys to staging, whose RPZ_DB
has only test accounts, so testers would have no real data; pointing it at production RPZ_DB runs unreviewed code
on real riders' data; and the branch drifts from `main` until it lands as one large MR behind everyone else's.
Proposal: test on `main`, not on a branch.
1. **Testers:** admins choose them in Settings (Jim, Dec 12): a "Testers" section next to "Features", working
   like the friends picker (search riders by name, add, remove). Adding a rider sets a tester flag on their record
   in RPZ_DB: E's `tester` role in `account_roles`, kept after Dec 20 rather than granted by hand. The flag is
   read into the session at sign-in, so checking it costs no read; features set to Test show only to flagged
   riders. One flag for all features, not a list per feature.
2. **A switch per feature:** `off` / `testers` / `on`, checked in the route (off or not a tester → "Unknown
   request.", nothing written) and in the UI (no button or menu item). **Jim sets them himself** (Jim, Dec 12):
   an admin-only "Features" section in Settings lists each switched feature with three chips (On / Test / Off).
   The switches live in a small RPZ_DB table, so a change needs no deploy; the rider page reads them in the same
   batch as the session, so they add no round trip.
3. **Small MRs**, each through `/mr-ready`, merged as soon as Sean approves, switched off. Conflicts stay small.
4. **Release** = switch to `on`; **rollback** = `off`. Delete the switch and its checks in the next MR after a
   feature is on for everyone, so they don't pile up.
Limits: schema changes must be additive (new tables, columns that may be empty) so switched-off code can sit next to
them; a rename or reshape is its own planned MR. Rides Sync and the Shortcut can't be gated by a server switch
alone: the script asks the server what it may do, or testers get a separate build. Early experiments: a short-lived
branch Jim tries alone on staging, brought into an MR (switched off) once worth showing testers.
Questions for Sean (raise with MR E's tester gate):
- The admin "Features" section with On / Test / Off chips and an RPZ_DB table behind it (Jim expects he'll agree)?
- Admins setting the `tester` role from a picker in Settings: fine, or should the flag be a column on the rider's
  account instead? (One flag for all features, not a list per feature.)
- Is he fine merging code that is switched off?
