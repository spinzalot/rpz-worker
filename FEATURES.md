# Features

Status as of Dec 9, 2026. Sizes: S = one short session, M = one full session, L = several.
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
- Saturday group ride: countdown, In/Maybe/Out, lavender Start → class timer, confetti, #ride-chatter, `?ridedemo=N`
- Graph ⚡: power over target zones, HR/RPM strips, FTP, copy/share; Strava (999 seats, open to all) and **Saved power** (last 5 Peloton rides)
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
- Browser tests in `redditpz/tests/` share one helper (`harness.py`); `run_all.py` runs all seven (Dec 8: `progress_cards`)

## In progress / waiting on someone

| Feature | Goal | Waiting on | Size |
|---|---|---|---|
| Beta announcement | Open the beta to more RPZers (drafts ready: announcement + pinned how-to) | Blake's OK | S |
| Max HR from Peloton | Confirm Peloton's field names fill the Max box | Jim syncs with the v5 bookmark | S |
| Sign-in on sourdoughrides.com | Live behind `RPZ_SIGNIN` in Sean's staging | Sean turns on prod at merge | — |
| Phase 2a follow-ups | MR !54 merged Dec 8 (bdb1e4de), live on staging (Dec 8). Left with Sean: per-visitor limit on `/power-on` (deferred), baseline figures, one 30+-ride sync on staging (25-ride insert vs D1's 100-value limit); 08baeb36's failed preview build is superseded (later builds pass) | Sean | S |
| Merge phase 2b: buddies, friends, group ride | **Merged Dec 9 as !56.** Follow-ups (size guard, RSVP retention, username pick, review nits) on Sean's branch `claude/rpz-2b-followups` (d6efab89, 3cd652bd; check and test:all pass) | Sean's review of MR !57 (opened Dec 9) | S |

## To build (suggested order)

| # | Feature | Goal | Depends on | Size |
|---|---|---|---|---|
| 1 | Browser tests: keep them current | Add a section or script per rider-facing change (start from `harness.py`, list it in `run_all.py`) | — | S |
| 3 | Program 30 setup | Load the 9-week Program 30 (starts Mon Jan 4, 2027): classes, weeks, Saturday rides | Program 30 class list from Blake/Clarisa | S |
| 5c | Merge phase 2c: Strava + gate + cleanup | Strava behind `RPZ_STRAVA` (test app on staging, Jim's app at cutover), validator gate (`RPZ_SIGNIN=testers`), feedback to Discord, Jim's admin views, port-or-drop check (MERGE.md "2c plan") | — (2a, 2b merged) | M |
| 6 | Merge phase 3: UI | Programs/Challenges pages, graph, group ride, settings in Sean's site (agreed mockup, Option B; ride card and Recent rides switches in Settings › Classes; iPhone/iPad sync = Shortcut only, bookmark for computers, CSV backup: MERGE.md Dec 8) | 2a–2c MRs | L |
| 7 | Merge phase 4: data move | Export/transform/import beta data; dry run on staging | 2a–2c MRs | M |
| 8 | Merge phase 5: cutover | Flag on, beta read-only, announce | 6, 7 | S |
| 9 | Full sync in chunks: the browser side | Server done in 2a (500 rides a request); the page splits the CSV and sends parts in order | 6 (UI) | S |
| 10 | Timer `#at=` MR | Late joiners start the Sean timer where the group is | Sean deploys `#at=` | S |
| 11 | Library challenges as filters | Define a challenge by instructor/type/length instead of a class list (e.g. all of Denis's PZ rides) | Sean's DB copy | M |
| 12 | Strava capacity | ~~Apply for more than 10 athletes~~ Done Dec 8: 999 approved, UI gate removed. Left: decide whose Strava app after merge | Merge | S |
| 13 | Program Designer | Admin tool to draft 6/9-week programs (TSS ramp, recency, instructors) | Sean's per-class data, after merge | L |
| 14 | Early-bird Saturday ride | Second group ride slot | Demand | S |
| — | Reddit sign-in | Deferred: Reddit approval unlikely (see CLAUDE.md) | Reddit | — |
| — | Recommendations ("mind tricks") | Deprioritized | — | M |

Suggested order (Dec 9): 5c and 3a in parallel now; 3b, 3d next week; then the phase 4 trial import and
validators (~Dec 21), 3c, cutover Jan 4 with the Strava fast follow; 3 (Program 30) before then; 10-14 after.
