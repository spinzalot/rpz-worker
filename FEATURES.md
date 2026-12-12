# Features

The plan: what we build and in what order. Sizes: S = one short session, M = one full session, L = several.
Letters = merge schedule, numbers = backlog; PROMPTS.md has one prompt per letter or number. What is happening now
(current item, waiting on someone) is in ACTIVE_WORK.md; what is finished is in docs/HISTORY.md. When an item is
done, add ✓ and the date to its "When" cell (schedule) or move its row to docs/HISTORY.md (backlog).

## Merge schedule (Jim, Dec 10): one MR a day, users move Dec 20

Beta freeze from Dec 11: fixes only; new work goes to Sean's site. Session starters are in PROMPTS.md (by letter).

| # | When | MR (Sean's worker) | Holds | Size |
|---|---|---|---|---|
| A | Dec 10 ✓ (!59 merged Dec 10) | 2c-2 Synced from Peloton (server) | `riders.peloton_user_id` + partial unique index; sync id/name rules, newer sync wins; `synced` on every rider list; add-friend rule (one synced holder → no picker); `/power-on` by id, username kept; tests through real routes; measure:rows | M |
| B | Dec 11 ✓ (!60 merged Dec 11; follow-ups in Sean's issue #61) | 2c Strava Connect | connect/disconnect, AES-GCM encrypted tokens, 999-athlete cap (no number shown to riders), Strava graph routes, `strava_links` mapping; port checklist of every beta action (ported / later / dropped) | M |
| — | Dec 11 ✓ (approved, MERGE.md 3. UI) | No MR: Settings and Help outline | A fresh Settings layout and task-based Help (Android and iPhone steps) for Jim to mark up; C builds to it | S |
| C1 | Dec 11 ✓ (!61 opened; Sean fixed the review's blockers, 79ea945d) | Phase 3a part 1: front end, core | shared `public/js/rpz.js` (versioned, cached a year); Settings › Syncing by device (long-press ↻ opens it), Classes (follow + per-device notes switches), Account (sign-in, join); full sync in parts (9); Rides Sync handoff on `/programs`; Help by task; Privacy; `GET /profile?progress=0` | L |
| C2 | Dec 13-15 | Phase 3a part 2: progress pages | Program page Option B (top bar), Challenges pages, progress grid, class lists, hand marks (gray ✓); `challenges.site_program` migration; Challenges on their own `/challenges` and `/challenges/<id>` pages (DECISIONS Dec 11); Rides Sync forwards to the last viewed page; first, the 6 non-blocking !61 findings | L |
| D | Dec 16-17 | Phase 3b: social, graphs, beta parity | buddies, friends with the picker, blue check, Saturday ride, Graph ⚡ (Saved power, Strava), Recent rides, Max HR (save only in-range FTP/Max, empty clears: the beta's Dec 11 bug), admin views via Sean's roles, feedback to Discord; Strava tested end to end on staging with Jim's app in a short test window (MERGE.md \"Strava test on staging\") | L |
| E | Dec 18-20 | User migration | import script in Sean's repo (code only; the export never goes into git); staging dry run Dec 18-19; Dec 20 Sean runs it on prod, `RPZ_SIGNIN` on; beta read-only with a banner; Rides Sync VERSION 8 (sourdoughrides addresses) + new Shortcut link; tester-only opening (`RPZ_SIGNIN` testers, invite link): validators on production Dec 18-19, everyone Dec 20; a trial import into production before validators start, run again at cutover (MERGE.md \"Data move\") | M |
| G | Dec 21-Jan 3 | Polish (small MRs) | Settings/Help wording from riders, Android tuning with Foof, migration fallout; "My programs" ☰ item and the rider's program pinned on /programs (mockup section 1, Jim Dec 11) | S each |
| F | ~Dec 28 | Program 30 classes | migration in `migrations-rpz/` that also deletes P30's `buddies_snapshot` row; can ride in G | S |

### Docs upkeep

Attached to the schedule items where it fits (from the Dec 10 docs reorganization):
- **C** ✓ Dec 11: docs/target/SOURDOUGH.md split into `ROUTES.md` (§1, §3, §5), `DATA.md` (§2, §4) and `COSTS.md`
  (§6); the reading map moved to MERGE.md "Target docs: reading map"; SOURDOUGH.md is a pointer for old references.
  ROUTES.md is 21 KB after C1: split §3 by MR (as built) with C2. Also: if sessions read redditpz/index.html
  whole (about 70k tokens) despite redditpz/CLAUDE.md's rule, add a PreToolUse hook that refuses a Read of
  index.html or help.html without a line range.
- **E** (with Rides Sync v8): move docs/beta/OPERATIONS.md "Releasing Rides Sync" into its own `docs/RIDES_SYNC.md`,
  since Rides Sync outlives the beta.
- **G** (after the rollback window): cut MERGE.md's phase table to one line per finished phase; add an "archived"
  line to the top of docs/beta/ARCHITECTURE.md and OPERATIONS.md and update README.md's status; add a check (a
  vitest test or script run by `npm test`) that fails when CLAUDE.md passes 5 KB or ACTIVE_WORK.md passes 3 KB.

## Other work

| # | Feature | Goal | Depends on | Size |
|---|---|---|---|---|
| 1 | Browser tests: keep them current | Add a section or script per rider-facing change (start from `harness.py`, list it in `run_all.py`) | — | S |
| 2 | Name reclaim (owner vs a holder without the check) | Not built (Jim, Dec 11: leave as built); revisit at the first real case. Plan in MERGE.md "Open plans" | A real case | M |
| 10 | Timer `#at=` MR | Late joiners start the Sean timer where the group is | Sean deploys `#at=` | S |
| 11 | Library challenges as filters | Define a challenge by instructor/type/length instead of a class list (e.g. all of Denis's PZ rides); plugs into C2's `/challenges/<id>` pages; consider a Challenge as a saved search on Sean's class browse page (DECISIONS Dec 11) | Sean's DB copy | M |
| 12 | Strava capacity | Strava raised the app to 999 (Dec 2026); ask for more when connects reach 900 | Connect count (D's admin view) | S |
| 13 | Program Designer (RPZ Planner) | Admin tool to draft 6/9-week programs (TSS ramp, recency, instructors) for Blake and Clarisa. **Port, no new features:** (a) back end in rpz-worker (`src/planner/`, own D1 PLANNER_DB, refresh script from Sean's SQLite copy, `/planner/api/me` + `/catalog`, `planner_admins` allowlist) built and tested locally Dec 12, not deployed (docs/planner/PLANNER.md); (b) front end in spinzalot/rpzplanner (its handoff/PROMPTS.md session 2); (c) later, the Programs planner on sourdoughrides, same `/catalog` contract from Sean's DB | (a) live: Sean's hosting OK, remote DB, admin ids (Jim) | L |
| 14 | Early-bird Saturday ride | Second group ride slot | Demand | S |
| 15 | Strava follow-ups (Sean's issue #61) | State bound to the session, per-account throttle, revoke in waitUntil, one athlete on two accounts, small items (docs/target/ROUTES.md "Strava as built") | Sean says who builds them | S-M |
| 16 | Device types | Note the kind of device each sign-in comes from (iPhone/iPad, Android, computer; from the browser at sign-in, one write, no extra round trip) and show admins how many riders use each, to guide Help and sync testing. Privacy page names it when it ships | Sign-in on Sean's site, admin page (D) | S |
| 17 | Tinkering with testers (after launch) | Try new features on sourdoughrides.com with a small tester group, without a long-lived preview branch: small MRs merged to Sean's `main`, each feature behind its own switch (`off` / `testers` / `on`) checked in its route and its UI, set by Jim with On / Test / Off chips in an admin "Features" section of Settings; testers chosen by admins in a "Testers" section beside it (a picker like friends' that sets a tester flag on the rider's record); release = switching it on, rollback = off. Keeps E's `testers` gate and `tester` role past Dec 20. Plan and questions for Sean: MERGE.md "Open plans" | Sean agrees (MERGE.md questions); E's tester gate | M (set-up), then S per feature |

## Deferred

| Feature | Why | Size |
|---|---|---|
| Reddit sign-in | Reddit approval unlikely (docs/DECISIONS.md); would need Sean's provider CHECK widened | — |
| Recommendations ("mind tricks") | Deprioritized | M |

Old numbers now in the schedule: 3 = F, 5c = B, 6 = C + D, 7 + 8 = E, 9 = C, 15 = A (beta part done Dec 10).
