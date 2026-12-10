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

## Feature 3: Program 30 setup (beta; on Sean's worker use F)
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

## Merge schedule (Dec 10): A-G below, in order. FEATURES.md "Merge schedule" has the dates.

Every MR prompt below starts with the same lines; they are written out in full so each one pastes on its own.

## A. Merge 2c-2: Synced from Peloton (Peloton user id), Dec 10
```
Read CLAUDE.md, MERGE.md and FEATURES.md (rpz-worker) first: MERGE.md "Decisions log", Dec 9 (design) and Dec 10
(Sean's answers, which win, and the MR schedule), and "Synced from Peloton: what the beta build taught us".
Sean's repo: where it is and how to reach it (GitLab API, not git) are in the RPZ Challenges environment's
description (get_environment); follow its worker/AGENTS.md.
This is MR A of the Dec 10 schedule. The beta has it (live Dec 10): port its rules and tests from
rpz-worker src/rpz/api.ts (verification(), apiSync, the verified flags), src/rpz/power.ts (powerOnFor) and
test/rpz/verify.test.ts + power.test.ts. Sean's worker names the flag `synced`, not `verified`.
Goal: Sean's worker learns which Peloton account each rider syncs from, so friend adds and /power-on rely on the
Peloton user id instead of a typed name.
In scope: migration in migrations-rpz/ (riders.peloton_user_id, nullable, partial unique index); POST /sync takes
the Peloton id and username (a pair or neither): a match marks the account (casing from Peloton), same id + new
name follows the rename unless another account holds the name, an id another account holds moves to the newer
sync (the other loses it), refusals before any write; `synced` on every route that lists riders; the add-friend
rule (one synced holder → added without the picker); /power-on by id, username kept for older Rides Sync; tests
through the real routes, each claim checked by breaking it; measure:rows scenarios for the changed routes; README.
Out of scope: linking accounts (needs a sign-in to both, later), the page (phase 3), Rides Sync itself.
Wording: "synced from this Peloton account", never "verified identity".
Start with a short plan before any code. Ask me anything MERGE.md doesn't settle; don't guess.
Run npm ci, npm run check, npm run test:all; push with the commits API only after they pass. Update MERGE.md/
FEATURES.md, commit, and draft the MR text, but don't open the MR until I say so.
```

## B. Merge 2c: Strava Connect + port checklist, Dec 11-12
```
Read CLAUDE.md, MERGE.md and FEATURES.md (rpz-worker, branch claude/jolly-bohr-laifv8, which is ahead of main) first. Sean's repo: where it is and how to reach it (GitLab
API, not git) are in the RPZ Challenges environment's description (get_environment); follow its worker/AGENTS.md.
This is MR B of the Dec 10 schedule (FEATURES.md "Merge schedule"). MR A (!59, synced from Peloton) merged Dec 10;
start from Sean's current main.
Goal: the Strava overlay on Sean's worker, and a checklist of every beta action so nothing is lost before Dec 20.
In scope: Strava connect/disconnect, the Strava part of the power, recent rides and ride traces routes, the
strava_links mapping, the 10-athlete limit ("pending Strava expansion"); access and refresh tokens stored
encrypted (AES-GCM, key in a Worker secret, random IV per row), never logged or returned (MERGE.md, Sean's
review changes); tests through the real routes; measure:rows. A checklist in MERGE.md of every rpz-worker action:
ported (which MR), coming in D, or dropped (image, usage and admin import are dropped).
Out of scope: admin views and feedback (MR D), UI, data move.
Files: Sean's worker/src/rpz/*, worker/test/, README; rpz-worker/src/rpz/{strava,api,power}.ts (reference).
Start with a short plan before any code. Ask me anything MERGE.md doesn't settle; don't guess.
Run npm ci, npm run check, npm run test:all; push with the commits API only after they pass. Update MERGE.md/
FEATURES.md, commit, and draft the MR text (no Claude session link, findings first, short bullets, every "a test
pins X" claim checked by breaking X), but don't open the MR until I say so.
```

## Beta fix: Strava open to every rider (Strava raised the app to 999), Dec 11
```
Read CLAUDE.md first (rpz-worker, branch claude/busy-heisenberg-0fbk4b, which is ahead of main), then redditpz's
CLAUDE.md (Help/Privacy/What's new rules). This is a beta fix allowed under the Dec 11 freeze.
Goal: Strava raised Jim's Strava app's limit from 10 to 999 athletes, so every beta rider can now connect Strava.
Riders must never see a limit or a number (no "10", no "999", no "pending Strava expansion"). Jim watches the count
and asks Strava for more at 900.
In scope (redditpz):
- index.html renderStrava(): drop `pending` (Connect grayed out for non-admins) and its "Pending Strava expansion"
  text; every signed-in rider gets the working Connect with Strava button. The Settings › Graphs summary line
  (updateSetSummaries, `sumGraphs`) says "Strava off" instead of "Strava pending" when not connected. Remove the
  "10 riders" comment.
- What happens if Strava ever refuses a connect (its limit reached): check how connectStrava's return path
  (stravaConnect action) shows the error today; it must read as a plain "Strava couldn't connect right now, try
  again later" kind of message with no number. Ask me before changing worker code for it.
- help.html: the Graphs topic (h-graphs) and Settings topic: no "pending", no limit; data-k drops "pending, strava
  expansion, strava limit, 10 riders" and keeps words riders search for (strava, connect strava). New What's new
  entry under today's date (move `open` to it): every rider can now connect Strava. Older What's new entries stay
  as they were (history).
- tests/app_power.py asserts the grayed-out button and "Pending Strava expansion": update it to check every rider
  (admin or not) gets an enabled Connect button and no limit text; run python3 tests/run_all.py.
- grep both repos' rider-facing files (index.html, help.html, privacy.html) for "10 riders", "pending", "expansion",
  "limit" near Strava; nothing may remain. privacy.html changes only if it mentions the limit.
- rpz-worker: no server cap exists in the beta (check src/rpz/strava.ts and api.ts stravaConnect to confirm);
  admin Strava list stays as is.
Out of scope: Sean's worker (MR !60 already has the 999 cap and no rider-facing number), the merged UI.
Plan briefly first. Commit redditpz as spinzalot <spinzalot88@gmail.com>, push to main only after I say so (it
deploys the live beta in ~1 min); then update CLAUDE.md (the Strava gotcha says this fix is not done yet) and
FEATURES.md, commit, push.
```

## Settings and Help outline (no MR), Dec 12
```
Read CLAUDE.md, MERGE.md and FEATURES.md (rpz-worker) first, and redditpz's CLAUDE.md.
Goal: before the front end moves to Sean's site, a cleaner Settings layout and task-based Help that I mark up.
In scope: a published page (artifact) with (1) every beta setting today, where it lives and what it does;
(2) a proposed Settings layout for Sean's site, grouped by what a rider is trying to do, with plain wording;
(3) a Help outline by task ("Get your rides in", "Find ride buddies", "Saturday ride", "Graphs", "Your data"),
with separate sync steps for iPhone/iPad (Shortcut only, no bookmarklet), Android (bookmark typed in the address
bar, CSV backup) and computers (drag the bookmark); (4) what moves, merges or goes away. Use redditpz index.html,
help.html and privacy.html as the source; questions riders asked (Foof on Android) as examples.
Out of scope: code changes in either repo; Sean's repo.
Start with a short plan. Save the approved outline into MERGE.md (phase 3) so MR C builds to it.
```

## C. Merge phase 3a: front end, core, Dec 13-15
```
Read CLAUDE.md, MERGE.md and FEATURES.md (rpz-worker) first, and redditpz's CLAUDE.md. Sean's repo: where it is
and how to reach it (GitLab API, not git) are in the RPZ Challenges environment's description (get_environment);
follow its worker/AGENTS.md. This is MR C of the Dec 10 schedule.
Goal: a rider on sourdoughrides.com can sign in, sync, and see their progress the way the beta shows it.
In scope: Programs and Challenges pages matching the mockup Sean approved
(https://claude.ai/artifact/NVFC4D5j2gurEE73gvX1oM; Option B, top bar on program pages, MERGE.md Dec 5);
progress grid, class lists, hand marks (gray ✓), join; the Sync panel by device (iPhone/iPad: the Shortcut only;
Android: the bookmark typed in the address bar, plus CSV; computers: drag the bookmark; CSV backup everywhere);
full sync in parts (500 rides a request, only the last part records it); Settings › Classes switches; Settings,
Help and Privacy to the outline in MERGE.md phase 3. Mobile first (iPhone Safari and Android Chrome).
Out of scope: buddies, friends, group ride, graphs, admin (MR D); data move; Rides Sync's addresses (MR E).
Files: Sean's worker/src/app.tsx, worker/src/rpz/pages.tsx, public assets; redditpz/index.html and help.html
(reference).
Start with a short plan before any code. Ask me anything MERGE.md doesn't settle; don't guess.
Run npm ci, npm run check, npm run test:all; push with the commits API only after they pass. Update MERGE.md/
FEATURES.md, commit, and draft the MR text, but don't open the MR until I say so.
```

## D. Merge phase 3b: social, graphs, beta parity, Dec 16-17
```
Read CLAUDE.md, MERGE.md and FEATURES.md (rpz-worker) first, and redditpz's CLAUDE.md. Sean's repo: where it is
and how to reach it (GitLab API, not git) are in the RPZ Challenges environment's description (get_environment);
follow its worker/AGENTS.md. This is MR D of the Dec 10 schedule.
Goal: everything else a beta rider uses works on sourdoughrides.com, so the Dec 20 move loses nothing.
In scope: buddies ("Also needs it"), friends with search and the picker, the blue check ("synced from this
Peloton account"), the Saturday group ride card (countdown, RSVPs, Discord links), Graph ⚡ (Saved power and
Strava), Recent rides, Max HR; Jim's admin views (sign-ups and methods, who has connected Strava) behind Sean's
account_roles admin role and /rpz/admin; feedback to a Discord channel (MERGE.md). Close every "coming in D" line
on MR B's port checklist. Help topics for each, to the outline.
Out of scope: data move, new features the beta doesn't have.
Files: Sean's worker/src/app.tsx, worker/src/rpz/*, public assets; redditpz/index.html (reference).
Start with a short plan before any code. Ask me anything MERGE.md doesn't settle; don't guess.
Run npm ci, npm run check, npm run test:all; push with the commits API only after they pass. Update MERGE.md/
FEATURES.md, commit, and draft the MR text, but don't open the MR until I say so.
```

## E. User migration, Dec 18-20
```
Read CLAUDE.md, MERGE.md and FEATURES.md (rpz-worker) first ("Data migration", "Table mapping"). Sean's repo: where
it is and how to reach it (GitLab API, not git) are in the RPZ Challenges environment's description
(get_environment); follow its worker/AGENTS.md. This is MR E of the Dec 10 schedule.
Goal: beta riders move to sourdoughrides.com on Sun Dec 20 with no re-sync.
In scope: an import script in Sean's repo (code only: the export never goes into git or chat) that maps rider_id
→ account_id, keeps sign-in identities, Peloton ids and blue checks, completions, hand marks, friends, Strava
links (re-encrypted), saved power, and drops email/usage/admin; counts and three riders spot-checked; rollback
steps; staging dry run Dec 18-19; the Dec 20 run book for Sean (import on prod, RPZ_SIGNIN on). In rpz-worker and
redditpz: a read-only switch and a banner pointing to sourdoughrides.com; Rides Sync VERSION 8 pointed at
sourdoughrides.com (bookmarklet and Shortcut rebuilt; I re-share the Shortcut and give you the new link);
announcement drafts (Discord, Reddit).
Out of scope: schema or API changes beyond what the import needs; new features.
Start with a short plan before any code. Ask me anything MERGE.md doesn't settle; don't guess.
Run the checks in each repo; push to Sean's repo with the commits API only after they pass. Update MERGE.md/
FEATURES.md, commit, and draft the MR text, but don't open the MR or push the beta switch until I say so.
```

## G. Polish after the move, Dec 21-Jan 3 (one per session)
```
Read CLAUDE.md, MERGE.md and FEATURES.md (rpz-worker) first. Sean's repo: where it is and how to reach it (GitLab
API, not git) are in the RPZ Challenges environment's description (get_environment); follow its worker/AGENTS.md.
This is MR G of the Dec 10 schedule: one small fix per MR.
Goal: <one of: Settings/Help wording from riders' questions | Android tuning with Foof | migration fallout> —
I'll paste the riders' reports.
Out of scope: anything else; add it to FEATURES.md instead.
Start with a short plan before any code. Run npm ci, npm run check, npm run test:all; push with the commits API
only after they pass. Update MERGE.md/FEATURES.md, commit, and draft the MR text, but don't open it until I say so.
```

## F. Program 30 classes on Sean's worker, ~Dec 28
```
Read CLAUDE.md, MERGE.md and FEATURES.md (rpz-worker) first. Sean's repo: where it is and how to reach it (GitLab
API, not git) are in the RPZ Challenges environment's description (get_environment); follow its worker/AGENTS.md.
This is MR F of the Dec 10 schedule.
Goal: Program 30 (9 weeks, starts Mon Jan 4, 2027) is the current Program on sourdoughrides.com on Jan 4.
I'll paste the class list (class ids or sourdoughrides.com links, by week and day).
In scope: one migration in migrations-rpz/ (challenge row, classes with week/slot, keys built like the beta's
0015/0019, count window, Saturday group ride class) that also deletes P30's buddies_snapshot row; a dry run on a
local copy; a What's new line on Sean's site.
Out of scope: UI changes.
Start with a short plan before any code. Run npm ci, npm run check, npm run test:all; push with the commits API
only after they pass. Update MERGE.md/FEATURES.md, commit, and draft the MR text, but don't open it until I say so.
```

## Feature 9: Full sync in chunks (now part of C)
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

## Feature 15: Synced from Peloton (beta)
```
Read CLAUDE.md (rpz-worker) first, and redditpz's CLAUDE.md; MERGE.md "Decisions log", Dec 9 (design) and Dec 10
(Sean's answers, which win where they differ).
Goal: in the beta, a sync proves which Peloton account a rider is: store their Peloton user id and show a blue
check on verified names, so the beta group can test it before it goes into sourdoughrides.com.

How it works:
- Rides Sync already reads Peloton's /api/me (me.id, me.username). It also sends the id (&pid=, 32 hex characters)
  to the app; the page passes the username and id with the `sync` action. CSV syncs carry neither and verify nothing.
- First verified sync (new riders) or next sync (existing riders): when the Peloton username matches the rider's
  (case ignored), store the Peloton id and the verified date, and take Peloton's exact casing of the name.
- Later syncs: same Peloton id with a new username = a rename. Update the stored name, unless another account holds
  it (keep the old name and say so). The page's check that refuses rides "from Peloton account X" must compare the
  Peloton id for a verified rider, not the name, or renames are refused.
- One Peloton id belongs to one account: when a second account syncs with an id another holds, the newer sync wins
  and the other account loses its id and check (a forged sync must not lock the real rider out). A shared id may
  suggest linking, but linking always needs a sign-in to both accounts.
- /power-on looks the rider up by Peloton id (Rides Sync sends it); keep the username lookup for older versions.
- Blue check (not green: green ✓ is a ridden class, gray ✓ a hand mark) beside verified names in friends, friend
  search, buddies and the group-ride card. Wording everywhere (check tooltip, Settings, Help, Privacy): "Synced from
  this Peloton account", never "verified identity". Settings shows the rider's own status ("Synced from Peloton
  account <name>" or "Sync with Rides Sync to show this").
- Joining already refuses a name another account holds. Plan how a real owner gets their name back from an
  unverified holder (suggestion: they may join under it, flagged, and the first verified sync for that name wins;
  the unverified holder must pick another name). Ask me before building this part.

In scope: migration 0022 (riders.peloton_user_id, unique when set; riders.verified_on), the sync action, the
responses that list riders (verified flag), peloton-sync.js (&pid=; bump VERSION to 7 and RIDES_SYNC_VERSION in
index.html so riders update), both builds (build-bookmarklet.sh, build-shortcut.sh), index.html UI, worker tests
through app.request, browser tests, Help (+ data-k: verified, blue check, badge, synced from Peloton), What's new, privacy.html
(new data: Peloton user id; date). Measure rows read/written for the changed sync.
Out of scope: linking accounts from a shared id alone, invite links, the follow-an-RPZ-account check, Sean's worker.
After the push: I re-share the Rides Sync Shortcut from the Shortcuts app and give you its new iCloud link for
index.html and help.html.
Start with a short plan before any code.
Update CLAUDE.md/FEATURES.md (and MERGE.md: what the beta taught us) and commit when done.
```
