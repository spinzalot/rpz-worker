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

## Merge phase 2: Worker API
```
Read CLAUDE.md and MERGE.md (rpz-worker) first. Sean's repo: where it is and how to reach it (GitLab API, not git) are in the RPZ Challenges environment's description (get_environment); follow its worker/AGENTS.md.
Goal: rider API on Sean's worker using his sessions/accounts: progress, buddies, sync, manual marks,
challenge view, friends, group ride, saved power, Strava graphs.
In scope: route style per MERGE.md's decision, handlers ported from rpz-worker/src/rpz/, tests in his
runner, CPU per request within his budget (chunk full sync if needed), cost arithmetic.
Follow MERGE.md's "Sean's review changes (Dec 7)": ISO added_on, NOCASE non-unique usernames,
encrypted Strava tokens, snapshot update on account delete.
Out of scope: UI, data move, admin/usage/feedback (separate decisions).
Files: Sean's worker/src/rpz/*, worker/test/; rpz-worker/src/rpz/{api,match,dates,power,strava}.ts.
Start with a short plan before any code.
Update MERGE.md/FEATURES.md and commit when done.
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
Goal: apply to Strava for more than 10 athletes, after deciding whose Strava app is used after the merge.
In scope: the application text, screenshots list, privacy/brand checks.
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
