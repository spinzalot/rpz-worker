# Features

Status as of Dec 11, 2026. Sizes: S = one short session, M = one full session, L = several.
Read CLAUDE.md first; merge work also needs MERGE.md.

## Done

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

## In progress / waiting on someone

| Feature | Goal | Waiting on | Size |
|---|---|---|---|
| Synced from Peloton: beta test | Beta riders update Rides Sync (Dec 10 Shortcut link is in) and sync; check blue checks and a real Peloton rename | Beta riders | S |
| Beta announcement | Open the beta to more RPZers (drafts ready: announcement + pinned how-to) | Blake's OK | S |
| Max HR from Peloton | Confirm Peloton's field names fill the Max box | Jim syncs with the v5 bookmark | S |
| Sign-in on sourdoughrides.com | Live behind `RPZ_SIGNIN` in Sean's staging | Sean turns on prod at merge | — |
| Phase 2a follow-ups | MR !54 merged Dec 8 (bdb1e4de), live on staging (Dec 8). Left with Sean: per-visitor limit on `/power-on` (deferred), baseline figures, one 30+-ride sync on staging (25-ride insert vs D1's 100-value limit); his staging preview build of 08baeb36 showed Failed | Sean | S |

## Merge schedule (Jim, Dec 10): one MR a day, users move Dec 20

Beta freeze from Dec 11: fixes only; new work goes to Sean's site. Session starters are in PROMPTS.md (by letter).

| # | When | MR (Sean's worker) | Holds | Size |
|---|---|---|---|---|
| A | Dec 10 (**built**: branch `claude/rpz-synced-from-peloton` d2aad440, MR text `merge/mr-2c2-synced-from-peloton.md`; **MR !59 merged Dec 10**) | 2c-2 Synced from Peloton (server) | `riders.peloton_user_id` + partial unique index; sync id/name rules, newer sync wins; `synced` on every rider list; add-friend rule (one synced holder → no picker); `/power-on` by id, username kept; tests through real routes; measure:rows | M |
| B | Dec 11-12 (**built**: branch `claude/rpz-strava` 1938ddcc, MR text `merge/mr-2c-strava.md`; **MR !60 merged Dec 11** 40a1d971, Sean's fixes 1a24774a; follow-ups in his issue #61; staging: Strava test app) | 2c Strava Connect | connect/disconnect, AES-GCM encrypted tokens, 999-athlete cap (no number shown to riders), Strava graph routes, `strava_links` mapping; port checklist of every beta action (ported / later / dropped) | M |
| — | Dec 12 | No MR: Settings and Help outline | A fresh Settings layout and task-based Help (Android and iPhone steps) for Jim to mark up; C builds to it | S |
| C | Dec 13-15 | Phase 3a: front end, core | Programs/Challenges pages (Option B), progress grid, class lists, hand marks; Sync panel by device (iPhone/iPad Shortcut only, Android bookmark typed in the address bar + CSV, computers drag the bookmark, CSV everywhere); full sync in chunks (9); Settings › Classes switches; join; Help/Privacy to the outline | L |
| D | Dec 16-17 | Phase 3b: social, graphs, beta parity | buddies, friends with the picker, blue check, Saturday ride, Graph ⚡ (Saved power, Strava), Recent rides, Max HR, admin views via Sean's roles, feedback to Discord | L |
| E | Dec 18-20 | User migration | import script in Sean's repo (code only; the export never goes into git); staging dry run Dec 18-19; Dec 20 Sean runs it on prod, `RPZ_SIGNIN` on; beta read-only with a banner; Rides Sync VERSION 8 (sourdoughrides addresses) + new Shortcut link | M |
| G | Dec 21-Jan 3 | Polish (small MRs) | Settings/Help wording from riders, Android tuning with Foof, migration fallout | S each |
| F | ~Dec 28 | Program 30 classes | migration in `migrations-rpz/` that also deletes P30's `buddies_snapshot` row; can ride in G | S |

## Other work

| # | Feature | Goal | Depends on | Size |
|---|---|---|---|---|
| 1 | Browser tests: keep them current | Add a section or script per rider-facing change (start from `harness.py`, list it in `run_all.py`) | — | S |
| 2 | Name reclaim (owner vs a holder without the check) | Plan in MERGE.md "Synced from Peloton: open plan"; build only after Jim's OK | Jim's answers | M |
| 10 | Timer `#at=` MR | Late joiners start the Sean timer where the group is | Sean deploys `#at=` | S |
| 11 | Library challenges as filters | Define a challenge by instructor/type/length instead of a class list (e.g. all of Denis's PZ rides) | Sean's DB copy | M |
| 12 | Strava capacity | Strava raised the app to 999 (Dec 2026); ask for more when connects reach 900 | Connect count (D's admin view) | S |
| 13 | Program Designer | Admin tool to draft 6/9-week programs (TSS ramp, recency, instructors) | Sean's per-class data, after merge | L |
| 14 | Early-bird Saturday ride | Second group ride slot | Demand | S |
| — | Reddit sign-in | Deferred: Reddit approval unlikely (see CLAUDE.md) | Reddit | — |
| — | Recommendations ("mind tricks") | Deprioritized | — | M |

Old numbers now in the schedule: 3 = F, 5c = B, 6 = C + D, 7 + 8 = E, 9 = C, 15 = A (beta part done Dec 10).
