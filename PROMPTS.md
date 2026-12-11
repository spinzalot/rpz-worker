# Session launch prompts

For Jim: start each new conversation with both repos attached (`spinzalot/rpz-worker` and `spinzalot/redditpz`)
and paste one prompt. One prompt = one session. Letters follow FEATURES.md "Merge schedule", numbers its backlog;
ACTIVE_WORK.md "Now" names the next one. Finished prompts: docs/PROMPTS_ARCHIVE.md.

Claude loads CLAUDE.md and ACTIVE_WORK.md by itself, so a prompt names only the extra sections to read. Prompts
state scope and limits, not facts: they point to the file that holds a fact instead of copying it.

---

## Templates

### Beta fix (during the freeze)
```
Beta fix: <what riders see, steps to reproduce>.
Read the docs/beta/ARCHITECTURE.md section for the area (and redditpz/CLAUDE.md for the page).
In scope: the smallest fix, a test that fails before it, Help/What's new if riders notice the fix.
Out of scope: new features (the beta is frozen; add ideas to FEATURES.md).
Start with a short plan before any code. Follow the end-of-session steps in CLAUDE.md.
```

### Backlog item
```
Feature <number>: <name>. Read <the sections it needs>.
Goal: …
In scope: …
Out of scope: …
Files: …
Start with a short plan before any code. Follow the end-of-session steps in CLAUDE.md.
```

## Merge schedule (Dec 10): A-G below, in order. FEATURES.md "Merge schedule" has the dates.

Every merge prompt ends with the same limits, written out in full so each one pastes on its own.

## Beta fix: Strava open to every rider (Strava raised the app to 999), Dec 11
```
Read docs/beta/ARCHITECTURE.md "Hand marks, Strava, Max HR"; redditpz/CLAUDE.md applies (Help/Privacy/What's new). This is a beta fix allowed under the Dec 11 freeze.
Goal: Strava raised Jim's Strava app's limit from 10 to 999 athletes, so every beta rider can now connect Strava.
Riders must never see a limit or a number (no "10", no "999", no "pending Strava expansion"). Jim watches the count
and asks Strava for more at 900.
In scope (redditpz):
- Start from commit 7d0bd11 on redditpz branch claude/modest-pascal-ul86x9 (built Dec 8, never merged): it already
  opens Connect for every rider, says "Strava off" in the summary, and updates tests/app_power.py, Help and What's
  new. Cherry-pick it onto main and resolve the help.html conflict (its What's new entry is dated Tue, Dec 8: move
  it under today's date). Then check it against every point below and finish what it misses (its h-graphs data-k
  still has "strava limit, strava seats").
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
deploys the live beta in ~1 min); then follow the end-of-session steps in CLAUDE.md (the Strava line in docs/beta/ARCHITECTURE.md says this
fix is not done yet).
```

## Settings and Help outline (no MR), Dec 12
```
Settings and Help outline. Read MERGE.md "Phases to come" (3. UI); redditpz/CLAUDE.md applies.
Goal: before the front end moves to Sean's site, a cleaner Settings layout and task-based Help that I mark up.
In scope: a published page (artifact) with (1) every beta setting today, where it lives and what it does;
(2) a proposed Settings layout for Sean's site, grouped by what a rider is trying to do, with plain wording;
(3) a Help outline by task ("Get your rides in", "Find ride buddies", "Saturday ride", "Graphs", "Your data"),
with separate sync steps for iPhone/iPad (Shortcut only, no bookmarklet), Android (bookmark typed in the address
bar, CSV backup) and computers (drag the bookmark); (4) what moves, merges or goes away. Use redditpz index.html,
help.html and privacy.html as the source; questions riders asked (Foof on Android) as examples.
Out of scope: code changes in either repo; Sean's repo.
Start with a short plan. Save the approved outline into MERGE.md "Phases to come" (3. UI) so MR C builds to it. Follow the
end-of-session steps in CLAUDE.md.
```

## C. Merge phase 3a: front end, core, Dec 13-15
```
Merge MR C. Read MERGE.md, then docs/target/SOURDOUGH.md §3 and docs/DECISIONS.md Dec 5 (mockup answers) and
Dec 8 (UI phase); redditpz/CLAUDE.md applies. This is MR C of the Dec 10 schedule.
Goal: a rider on sourdoughrides.com can sign in, sync, and see their progress the way the beta shows it.
In scope: Programs and Challenges pages matching the mockup Sean approved
(https://claude.ai/artifact/NVFC4D5j2gurEE73gvX1oM; Option B, top bar on program pages, DECISIONS Dec 5);
progress grid, class lists, hand marks (gray ✓), join; the Sync panel by device (iPhone/iPad: the Shortcut only;
Android: the bookmark typed in the address bar, plus CSV; computers: drag the bookmark; CSV backup everywhere);
full sync in parts (500 rides a request, only the last part records it); Settings › Classes switches; Settings,
Help and Privacy to the outline in MERGE.md "Phases to come". Mobile first (iPhone Safari and Android Chrome).
Out of scope: buddies, friends, group ride, graphs, admin (MR D); data move; Rides Sync's addresses (MR E).
Files: Sean's worker/src/app.tsx, worker/src/rpz/pages.tsx, public assets; redditpz/index.html and help.html
(reference).
Start with a short plan before any code. Ask me anything the docs don't settle; don't guess.
Run npm ci, npm run check, npm run test:all; push with the commits API only after they pass. Follow the
end-of-session steps in CLAUDE.md, and draft the MR text, but don't open the MR until I say so.
Run `/mr-ready` before drafting the MR text.
```

## D. Merge phase 3b: social, graphs, beta parity, Dec 16-17
```
Merge MR D. Read MERGE.md, then docs/target/SOURDOUGH.md §3 and §4; redditpz/CLAUDE.md applies.
This is MR D of the Dec 10 schedule.
Goal: everything else a beta rider uses works on sourdoughrides.com, so the Dec 20 move loses nothing.
In scope: buddies ("Also needs it"), friends with search and the picker, the blue check ("synced from this
Peloton account"), the Saturday group ride card (countdown, RSVPs, Discord links), Graph ⚡ (Saved power and
Strava), Recent rides, Max HR; Jim's admin views (sign-ups and methods, who has connected Strava) behind Sean's
account_roles admin role and /rpz/admin; feedback to a Discord channel (SOURDOUGH §2). Close every "coming in D" line
on MR B's port checklist. Help topics for each, to the outline.
Out of scope: data move, new features the beta doesn't have.
Files: Sean's worker/src/app.tsx, worker/src/rpz/*, public assets; redditpz/index.html (reference).
Start with a short plan before any code. Ask me anything the docs don't settle; don't guess.
Run npm ci, npm run check, npm run test:all; push with the commits API only after they pass. Follow the
end-of-session steps in CLAUDE.md, and draft the MR text, but don't open the MR until I say so.
Run `/mr-ready` before drafting the MR text.
```

## E. User migration, Dec 18-20
```
Merge MR E. Read MERGE.md ("Data migration", "Phases to come"), then docs/target/SOURDOUGH.md §2, §4, §5, and
docs/beta/OPERATIONS.md "Releasing Rides Sync". This is MR E of the Dec 10 schedule.
Goal: beta riders move to sourdoughrides.com on Sun Dec 20 with no re-sync.
In scope: an import script in Sean's repo (code only: the export never goes into git or chat) that maps rider_id
→ account_id, keeps sign-in identities, Peloton ids and blue checks, completions, hand marks, friends, Strava
links (re-encrypted), saved power, and drops email/usage/admin; counts and three riders spot-checked; rollback
steps; staging dry run Dec 18-19; the Dec 20 run book for Sean (import on prod, RPZ_SIGNIN on). In rpz-worker and
redditpz: a read-only switch and a banner pointing to sourdoughrides.com; Rides Sync VERSION 8 pointed at
sourdoughrides.com (bookmarklet and Shortcut rebuilt; I re-share the Shortcut and give you the new link);
announcement drafts (Discord, Reddit). Also the tester-only opening and the trial import into production
(MERGE.md "4. Data move"): propose the wave dates first.
Out of scope: schema or API changes beyond what the import needs; new features.
Start with a short plan before any code. Ask me anything the docs don't settle; don't guess.
Run the checks in each repo; push to Sean's repo with the commits API only after they pass. Follow the
end-of-session steps in CLAUDE.md, and draft the MR text, but don't open the MR or push the beta switch until I say so.
Run `/mr-ready` before drafting the MR text.
```

## G. Polish after the move, Dec 21-Jan 3 (one per session)
```
Merge MR G. Read MERGE.md, then the docs/target/SOURDOUGH.md section for the area.
This is MR G of the Dec 10 schedule: one small fix per MR.
Goal: <one of: Settings/Help wording from riders' questions | Android tuning with Foof | migration fallout> —
I'll paste the riders' reports.
Out of scope: anything else; add it to FEATURES.md instead.
Start with a short plan before any code. Run npm ci, npm run check, npm run test:all; push with the commits API
only after they pass. Follow the end-of-session steps in CLAUDE.md, and draft the MR text, but don't open it
until I say so.
Run `/mr-ready` before drafting the MR text.
```

## F. Program 30 classes on Sean's worker, ~Dec 28
```
Merge MR F. Read MERGE.md, then docs/target/SOURDOUGH.md §4 and docs/beta/ARCHITECTURE.md "Database schema"
(how the beta builds class keys).
This is MR F of the Dec 10 schedule.
Goal: Program 30 (9 weeks, starts Mon Jan 4, 2027) is the current Program on sourdoughrides.com on Jan 4.
I'll paste the class list (class ids or sourdoughrides.com links, by week and day).
In scope: one migration in migrations-rpz/ (challenge row, classes with week/slot, keys built like the beta's
0015/0019, count window, Saturday group ride class) that also deletes P30's buddies_snapshot row; a dry run on a
local copy; a What's new line on Sean's site.
Out of scope: UI changes.
Start with a short plan before any code. Run npm ci, npm run check, npm run test:all; push with the commits API
only after they pass. Follow the end-of-session steps in CLAUDE.md, and draft the MR text, but don't open it
until I say so.
Run `/mr-ready` before drafting the MR text.
```

## Backlog

## Feature 10: Timer `#at=` MR
```
Feature 10. Read MERGE.md "Working in Sean's repo"; redditpz/CLAUDE.md applies.
Goal: late joiners start Sean's class timer where the group is (#at=<seconds>), and the Saturday Start
button passes it.
In scope: the MR for Sean's timer page, redditpz rideClockHtml link, timer-sync bookmarklet.
Out of scope: other group ride changes.
Files: redditpz/tools/timer-sync.js, index.html (rideClockHtml); Sean's timer page.
Start with a short plan before any code.
Follow the end-of-session steps in CLAUDE.md.
```

## Feature 11: Library challenges as filters
```
Feature 11. Read docs/beta/ARCHITECTURE.md "Database schema" and "Sync", and docs/target/SOURDOUGH.md §2.
Goal: define a library Challenge by rules (instructor, type, length, date range) instead of a hand
list, e.g. "all of Denis's PZ rides", tested against a copy of Sean's class data.
In scope: challenge definition format, how classes get materialized (and added_on/full_owed), admin flow.
Out of scope: UI redesign.
Files: rpz-worker/migrations, src/rpz/api.ts, match.ts; MERGE.md (where class lists live).
Start with a short plan before any code.
Follow the end-of-session steps in CLAUDE.md.
```

## Feature 12: Strava capacity
```
Feature 12. Read docs/beta/ARCHITECTURE.md "Hand marks, Strava, Max HR" and docs/target/SOURDOUGH.md §2 (Strava).
Goal: when Strava connects reach 900, ask Strava to raise Jim's app above its 999 athletes (MR B kept Jim's app,
moving its callback domain to sourdoughrides.com on Dec 20).
In scope: the application text, screenshots list, privacy/brand checks.
Out of scope: code.
Start with a short plan before any drafting.
Follow the end-of-session steps in CLAUDE.md.
```

## Feature 13: Program Designer
```
Feature 13. Read MERGE.md and docs/target/SOURDOUGH.md §1.
Goal: an admin tool that drafts a 6/9-week program (TSS ramp, class types, instructor/language mix,
recency vs past programs) with locked slots and alternatives, exporting a Program and Reddit post text.
In scope: design and a first working draft against Sean's per-class data.
Out of scope: rider-facing pages.
Start with a short plan before any code.
Follow the end-of-session steps in CLAUDE.md.
```

## Feature 14: Early-bird Saturday ride
```
Feature 14. Read docs/beta/ARCHITECTURE.md "Group ride" and "API"; redditpz/CLAUDE.md applies.
Goal: a second Saturday group ride slot (earlier start) with its own countdown and RSVPs.
In scope: group ride key/time, card UI, tests, Help + What's new.
Out of scope: other group ride changes.
Files: redditpz/index.html (renderRide, loadRide), rpz-worker/src/rpz/api.ts (groupRide).
Start with a short plan before any code.
Follow the end-of-session steps in CLAUDE.md.
```
