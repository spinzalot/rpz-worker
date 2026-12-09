# Session launch prompts

Start each new conversation with both repos attached (`spinzalot/rpz-worker` and `spinzalot/redditpz`)
and paste one prompt. One prompt = one session. Order follows FEATURES.md.

---

## Feature 1: Browser tests, one shared setup
```
Read CLAUDE.md (rpz-worker) first, and redditpz's CLAUDE.md.
Goal: make redditpz/tests/ easy to extend: one shared helper for the server, fake api() and page setup,
used by all five scripts, plus a run-all script.
In scope: refactor tests/*.py only; same checks, same output.
Out of scope: app or worker changes; new checks.
Files: redditpz/tests/*.py, tests/README.md.
Start with a short plan before any code.
Update CLAUDE.md/FEATURES.md and commit when done.
```

## Feature 2: Hand marks for library Challenges
```
Read CLAUDE.md (rpz-worker) first, and redditpz's CLAUDE.md.
Goal: let riders mark a library Challenge class done by hand (like long-pressing a Program day), with the
same check marks and celebrations.
In scope: the challenge list UI (long-press or a ✓ button), toggleManual for library classes, buddies
counting, tests, Help + What's new.
Out of scope: Program grid changes, sync changes.
Files: redditpz/index.html (toggleManual, list rendering, celebrate), help.html; rpz-worker
src/rpz/api.ts (apiToggleManual, progress), test/rpz/*.
Start with a short plan before any code.
Update CLAUDE.md/FEATURES.md and commit when done.
```

## Feature 3: Program 30 setup
```
Read CLAUDE.md (rpz-worker) first.
Goal: load Program 30 (9 weeks, starts Mon Jan 4, 2027) so it's the current Program on Jan 4.
I'll paste the class list (class ids or sourdoughrides.com links, by week and day).
In scope: one data migration (challenge row + classes with week/slot, keys built like 0015/0019),
count window, Saturday group ride class, a dry run on a local sqlite copy, What's new.
Out of scope: UI changes.
Files: rpz-worker/migrations/NNNN_program30.sql, src/rpz/match.ts (key rules), dates.ts; redditpz/help.html.
Start with a short plan before any code.
Update CLAUDE.md/FEATURES.md and commit when done.
```

## Merge phase 1: Schema
```
Read CLAUDE.md and MERGE.md (rpz-worker) first. Sean's repo: where it is and how to reach it (GitLab API, not git) are in the RPZ Challenges environment's description (get_environment); follow its worker/AGENTS.md.
Goal: rider tables in Sean's RPZ_DB (worker/migrations-rpz/), keyed by his accounts.account_id (a UUID;
riders are found through his identities table). Follow MERGE.md's table mapping and Dec 6 decisions.
In scope: migrations for the tables MERGE.md marks new/map: a rider profile table keyed by account_id
with ON DELETE CASCADE (not columns on accounts), challenges/classes/type_rules, completions, manual,
friends, group_rsvps, strava_links, power_traces, and buddies_snapshot (one row per challenge, JSON +
built_at); indexes; cost arithmetic for the MR (rows read/written per request and per rider per day,
snapshot rebuild rows read and estimated row size). No feedback, admin or usage tables.
Ask me anything MERGE.md doesn't settle; don't guess.
Out of scope: API handlers (incl. snapshot rebuild code), UI, data move.
Files: Sean's worker/migrations-rpz/, worker/src/rpz/ types; rpz-worker/migrations (reference).
Start with a short plan before any code.
Update MERGE.md/FEATURES.md and commit when done.
```

## Merge phase 2a: progress, sync, hand marks, saved power
```
Read CLAUDE.md and MERGE.md (rpz-worker) first. Sean's repo: where it is and how to reach it (GitLab API, not git) are in the RPZ Challenges environment's description (get_environment); follow its worker/AGENTS.md.
Goal: the first rider routes on Sean's worker, on his cookie session and accounts (one route per action
under /rpz/api, per MERGE.md): profile (boot/me), join, settings, challenge view, progress, sync (ordinary
and full; chunk the full sync if it can't fit his CPU budget), hand marks (toggleManual), and Peloton saved
power (powerSave, savePower, powerTrace, the saved-ride part of recentRides/rideTraces, GET /power-on with
CORS to members.onepeloton.com).
Follow MERGE.md's "Sean's review changes (Dec 7)": ISO classes.added_on, NOCASE non-unique usernames.
In scope: handlers ported from rpz-worker/src/rpz/ (api, match, dates, power), tests in his runner
(round trips, bad input), cost arithmetic per route (rows read/written, CPU, requests per month).
Out of scope: buddies, the snapshot updates (MR 2b adds them to sync, hand marks, join, settings and
account delete), friends, group ride, Strava, admin, UI, data move.
Files: Sean's worker/src/rpz/*, worker/test/, README; rpz-worker/src/rpz/{api,match,dates,power}.ts.
Start with a short plan before any code. Ask me anything MERGE.md doesn't settle; don't guess.
Update MERGE.md/FEATURES.md, commit, and draft the MR text (Sean's template, cost section filled in), but don't open the MR until I say so.
```

## Merge 2a follow-up: RPZ rows-read scenarios
```
Read CLAUDE.md and MERGE.md (rpz-worker) first. Sean's repo: where it is and how to reach it (GitLab API, not git) are in the RPZ Challenges environment's description (get_environment); follow its worker/AGENTS.md.
Goal: make the RPZ rider routes' rows-read figures reproducible in Sean's own tool. MR !54 (phase 2a, merged
Dec 8) measured them once with a test that was never committed, and his review asked for a way to rerun them.
Add RPZ scenarios to his `npm run measure:rows` (worker/scripts/measure-rows.ts and scripts/lib; see his
README "Measuring rows read"): seed synthetic data into the local RPZ_DB (challenges and classes shaped like
scripts/measure-rpz-db.mjs's: 4 challenges, 446 classes; riders at 50, 300 and 1,000, with 300 rides each and
one with 1,000, 5 saved rides each), then print rows read, rows written and plans for each 2a route's batches,
built by the routes' own query functions (riders.ts, power.ts), not copies.
Scenarios: profile, progress (36- and 250-class), settings, challenge view, join, power-save, manual on/off,
power save (1 and 5 rides), trace, power-on, sync ordinary (0 and 3 new rides), sync 500-ride part and last part.
Done when it reproduces MR !54's table (profile 54, progress 210 / 1,314, sync 124 / 1,426, part 547 / 1,864,
the same at every rider count) or explains each difference, and 2b can add buddies scenarios the same way.
Out of scope: changing any route or query; buddies (2b).
Files: Sean's worker/scripts/measure-rows.ts, scripts/lib/*, worker/README.md, package.json if needed;
rpz-worker/scripts/measure-rpz-db.mjs (seed shapes), merge/mr-02a-rider-routes.md (the table).
Start with a short plan before any code. Ask me anything MERGE.md doesn't settle; don't guess.
Update MERGE.md/FEATURES.md, commit, and draft the MR text (Sean's template, cost section filled in), but don't open the MR until I say so.
```

## Merge phase 2b: buddies, friends, group ride
```
Read CLAUDE.md and MERGE.md (rpz-worker) first. Sean's repo: where it is and how to reach it (GitLab API, not git) are in the RPZ Challenges environment's description (get_environment); follow its worker/AGENTS.md.
Goal: buddies, friends and the Saturday group ride on Sean's worker, building on MR 2a's routes.
In scope: the buddies view and the buddies_snapshot updates (choose full rebuild vs updating the writer's
entry, using MERGE.md's Buddies figures and ideas; hook them into sync, hand marks, join, settings/
visibility and account delete, which the cascade doesn't cover); friendSearch/friendAdd/friendRemove
(usernames are NOCASE and not unique); groupRide and groupRsvp. Tests in his runner, cost arithmetic
including snapshot size and rows per update at 300 and 1,000 riders (scripts/measure-rpz-db.mjs).
Out of scope: Strava, admin, UI, data move.
Files: Sean's worker/src/rpz/*, worker/test/, README; rpz-worker/src/rpz/api.ts (buddies, friends, group ride).
Start with a short plan before any code. Ask me anything MERGE.md doesn't settle; don't guess.
Update MERGE.md/FEATURES.md, commit, and draft the MR text (Sean's template, cost section filled in), but don't open the MR until I say so.
```

## Merge phase 2b, part 2: move onto main and open the MR
```
Read CLAUDE.md and MERGE.md (rpz-worker) first, especially "Phase 2b as built" and the !55 notes. Sean's repo: where it is and how to reach it (GitLab API, not git) are in the RPZ Challenges environment's description (get_environment); follow its worker/AGENTS.md.
Goal: 2b (buddies, friends, group ride) is built on branch claude/rider-routes-2b (a863ed71), on !55's pre-review head cf9e0a01. !55 merged with Sean's fixes (2d6cf035), so move 2b onto main: download main's worker/, re-apply 2b's commit (diff cf9e0a01..a863ed71), resolve conflicts with Sean's a1acd21e (syncSpans in match.ts used by the sync scenarios; scenario names say which rider they run as, so name 2b's new scenarios the same way; README wording). Then npm ci, npm run check, npm run test:all, and rerun `npm run measure:rows -- --rpz --riders 50,300,1000` to refresh the figures in merge/mr-02b-buddies-friends-group-ride.md and README.
Update the MR text to Sean's !55 review preferences: no Claude session link, short bullets, lead with findings, every claim about what a test pins must be true (check by breaking the thing it pins).
Push as a new branch from main with the commits API only after check and test:all pass. Update MERGE.md/FEATURES.md, commit, push. Don't open the MR until I say so.
```

## Merge phase 2c: Strava behind a switch, validator gate, feedback, cleanup
```
Read CLAUDE.md and MERGE.md (rpz-worker) first, especially MERGE.md "2c plan (Dec 9)". Sean's repo: where it is and how to reach it (GitLab API, not git) are in the RPZ Challenges environment's description (get_environment); follow its worker/AGENTS.md.
Goal: the rest of the rider back end on Sean's worker, with Strava ported now but switched on per site.
In scope:
- Strava: stravaConnect/stravaDisconnect, Strava power (the power route) and the Strava part of
  recentRides/rideTraces, behind RPZ_STRAVA = off | testers | on (default off). App id as a [vars] value,
  client secret and token key as Worker secrets, per environment; redirect URI from the request's host.
  Tokens stored encrypted (AES-GCM, random IV per row), never logged or returned. Respect the app's rate
  limits (CLAUDE.md "Strava"). Staging is tested with a separate test Strava app; production uses Jim's app.
- Validator gate: RPZ_SIGNIN gains "testers"; rider routes answer only accounts with a tester or admin role
  in account_roles (409 "not open yet" otherwise, nothing written); invite link ?rpz=<code> sets a cookie
  that shows the RPZ menu and sign-in; the role rides in the session so the check costs no read.
- Feedback: a route that posts to a Discord webhook (Worker secret), nothing stored.
- Admin: Jim's views (sign-ups and methods, who has connected Strava) behind the admin role and /rpz/admin.
- Check every rpz-worker action is ported or deliberately dropped (image, usage and admin actions are dropped).
Out of scope: UI, data move, switching any Strava app's callback domain.
Files: Sean's worker/src/rpz/*, worker/test/, README; rpz-worker/src/rpz/{strava,api,feedback}.ts.
If MR !57 is still open, branch from main and rebase after it merges.
Start with a short plan before any code. Ask me anything MERGE.md doesn't settle; don't guess.
List the secrets and vars Sean must set (staging and production) in the MR text.
Update MERGE.md/FEATURES.md, commit, and draft the MR text (Sean's template, cost section filled in), but don't open the MR until I say so.
```

## Merge phase 3: UI
```
Read CLAUDE.md and MERGE.md (rpz-worker) first. Sean's repo: where it is and how to reach it (GitLab API, not git) are in the RPZ Challenges environment's description (get_environment); follow its worker/AGENTS.md.
Goal: Programs and Challenges pages on sourdoughrides.com matching the mockup Sean approved
(https://claude.ai/artifact/NVFC4D5j2gurEE73gvX1oM; his answers are in MERGE.md's Decisions log, Dec 5: Option B, top bar on program pages): progress
grid, class details with graph, buddies, group ride card, settings (Graphs, feedback), Help/Privacy merged.
In scope: Sean's page templates/styles, Rides Sync bookmarklet pointed at sourdoughrides.com.
Out of scope: API changes (phase 2), data move.
Files: Sean's worker/src/app.tsx, worker/src/rpz/pages.tsx, public assets; redditpz/index.html (reference).
Start with a short plan before any code.
Update MERGE.md/FEATURES.md and commit when done.
```

## Merge phase 4: Data move
```
Read CLAUDE.md and MERGE.md (rpz-worker) first.
Goal: move beta riders' data into Sean's RPZ_DB with no re-sync: export, transform, import, verify.
In scope: a script in rpz-worker/scripts/ (rider_id → account_id, drop email/usage/admin), a dry run on
Sean's staging, counts and 3 riders spot-checked, rollback steps.
Out of scope: schema or API changes.
Files: rpz-worker/scripts/, migrations (reference), MERGE.md.
Start with a short plan before any code.
Update MERGE.md/FEATURES.md and commit when done.
```

## Merge phase 5: Cutover
```
Read CLAUDE.md and MERGE.md (rpz-worker) first.
Goal: go live on sourdoughrides.com before Program 30 (Jan 4, 2027).
In scope: final data move, RPZ_SIGNIN on in prod (Sean), beta read-only with a banner pointing to
sourdoughrides.com, announcement drafts (Discord, Reddit), rollback window plan.
Out of scope: new features.
Files: redditpz/index.html (banner, read-only), rpz-worker (read-only switch), MERGE.md.
Start with a short plan before any code.
Update MERGE.md/FEATURES.md and commit when done.
```

## Feature 9: Full sync in chunks
```
Read CLAUDE.md (rpz-worker) first.
Goal: keep a full sync of a 10K-ride history under the CPU budget per request by sending it in chunks.
In scope: app splits big files into ordered chunks; worker matches each; full_owed cleared on the last;
tests with a 10K-ride fixture; measured CPU/rows per chunk.
Out of scope: ordinary sync, matching rules.
Files: redditpz/index.html (syncFile, slimWorkouts); rpz-worker/src/rpz/api.ts (apiSync), test/rpz/synccost.test.ts.
Start with a short plan before any code.
Update CLAUDE.md/FEATURES.md and commit when done.
```

## Feature 10: Timer `#at=` MR
```
Read CLAUDE.md (rpz-worker) first. Sean's repo: where it is and how to reach it (GitLab API, not git) are in the RPZ Challenges environment's description (get_environment); follow its worker/AGENTS.md.
Goal: late joiners start Sean's class timer where the group is (#at=<seconds>), and the Saturday Start
button passes it.
In scope: the MR for Sean's timer page, redditpz rideClockHtml link, timer-sync bookmarklet.
Out of scope: other group ride changes.
Files: redditpz/tools/timer-sync.js, index.html (rideClockHtml); Sean's timer page.
Start with a short plan before any code.
Update CLAUDE.md/FEATURES.md and commit when done.
```

## Feature 11: Library challenges as filters
```
Read CLAUDE.md (rpz-worker) first.
Goal: define a library Challenge by rules (instructor, type, length, date range) instead of a hand
list, e.g. "all of Denis's PZ rides", tested against a copy of Sean's class data.
In scope: challenge definition format, how classes get materialized (and added_on/full_owed), admin flow.
Out of scope: UI redesign.
Files: rpz-worker/migrations, src/rpz/api.ts, match.ts; MERGE.md (where class lists live).
Start with a short plan before any code.
Update CLAUDE.md/FEATURES.md and commit when done.
```

## Feature 12: Strava capacity
```
Read CLAUDE.md (rpz-worker) first.
Goal: decide whose Strava app is used after the merge (ours now has 999 athletes, approved Dec 8, 2026).
In scope: the decision, any re-application text, privacy/brand checks.
Out of scope: code.
Start with a short plan before any drafting.
Update CLAUDE.md/FEATURES.md and commit when done.
```

## Feature 13: Program Designer
```
Read CLAUDE.md and MERGE.md (rpz-worker) first.
Goal: an admin tool that drafts a 6/9-week program (TSS ramp, class types, instructor/language mix,
recency vs past programs) with locked slots and alternatives, exporting a Program and Reddit post text.
In scope: design and a first working draft against Sean's per-class data.
Out of scope: rider-facing pages.
Start with a short plan before any code.
Update CLAUDE.md/FEATURES.md and commit when done.
```

## Feature 14: Early-bird Saturday ride
```
Read CLAUDE.md (rpz-worker) first, and redditpz's CLAUDE.md.
Goal: a second Saturday group ride slot (earlier start) with its own countdown and RSVPs.
In scope: group ride key/time, card UI, tests, Help + What's new.
Out of scope: other group ride changes.
Files: redditpz/index.html (renderRide, loadRide), rpz-worker/src/rpz/api.ts (groupRide).
Start with a short plan before any code.
Update CLAUDE.md/FEATURES.md and commit when done.
```
