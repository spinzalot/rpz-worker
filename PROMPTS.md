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

## Settings and Help outline (no MR): done Dec 11, approved outline in MERGE.md 3. UI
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

## C. Merge phase 3a: front end, core (C1 built Dec 11; C2 Dec 13-15)
C1 (shared script, Settings, sync in parts, Help, Privacy) is built: MERGE.md "Phase status". C2:
```
Merge MR C2. Read MERGE.md, then docs/target/ROUTES.md §3 ("MR C1 as built" first) and docs/DECISIONS.md Dec 5
(mockup answers), Dec 8 (UI phase) and Dec 11 (C split); redditpz/CLAUDE.md applies. C1 must be merged first
(or build C2 on its branch).
Goal: a rider on sourdoughrides.com sees their progress the way the beta shows it.
In scope: Programs and Challenges pages matching the mockup Sean approved
(https://claude.ai/artifact/NVFC4D5j2gurEE73gvX1oM; Option B, top bar on program pages, DECISIONS Dec 5);
progress grid, class lists, hand marks (gray ✓), C1's Classes switches applied; `challenges.site_program`
(nullable, Sean's friendly name; a migrations-rpz migration); Rides Sync landing on /programs forwards to the last
viewed program or challenge page; library Challenges on their own `/challenges` and `/challenges/<id>` pages, kept thin
for Feature 11 (DECISIONS Dec 11).
Mobile first (iPhone Safari and Android Chrome).
Out of scope: buddies, friends, group ride, graphs, admin (MR D); data move; Rides Sync's addresses (MR E).
Files: Sean's worker/src/rpz/ (pages, a new progress page), public/js/rpz.js; redditpz/index.html (reference);
Sean's src/views/program-page.tsx (the page Option B plugs into).
Plan agreed Dec 11 (docs/DECISIONS.md "C2 plan"); build to it, show me only what changes from it:
1. First commit: the 6 non-blocking findings of Sean's !61 review (MERGE.md "Phase status"), each with a test,
   listed apart in the MR text.
2. Migration 0006: nullable `challenges.site_program` (no index: small table, row count in the MR).
3. `GET /profile?program=<friendlyName>`: profile + that program's progress in one round trip (no progress when
   no challenge links to the page).
4. `/program/:friendlyName`, flag on only (flag off: identical bytes, Sean's parity tests): ☰ top bar; a small
   loader fetches rpz.js only for signed-in riders (the menu's localStorage marker); compact header, space held;
   split view (tiles left, Option B pane and lists right) on computers and sideways phones, one column upright;
   ✓ ✓² ↺ gray ✓ 🔥, today's ring, zone strips + Zones; Next ride first, Ridden/Aired, Show done; Graph and
   Timer to Sean's /ride/:id pages, Peloton link (Graph ⚡ is D); Settings › Classes switches applied.
5. `/challenges` and `/challenges/<id>`: cached for everyone; signed out see the class lists, signed in add
   progress and hand marks; no calendar; thin for Feature 11.
6. Forwarding: after a Rides Sync handoff on /programs, go to the last program or challenge page viewed on that
   device.
Not in C2 (G): a "My programs" ☰ item and the rider's program pinned on /programs (mockup section 1).
C2 builds on !61's branch at 79ea945d or later; if Sean squashes !61, rebase onto his main.
Run npm ci, npm run check, npm run test:all; push with the commits API only after they pass. Follow the
end-of-session steps in CLAUDE.md, and draft the MR text, but don't open the MR until I say so.
Run `/mr-ready` before drafting the MR text.
```

## D. Merge phase 3b: social, graphs, beta parity, Dec 16-17
```
Merge MR D. Read MERGE.md, then docs/target/ROUTES.md §3 and DATA.md §4; redditpz/CLAUDE.md applies.
This is MR D of the Dec 10 schedule.
Goal: everything else a beta rider uses works on sourdoughrides.com, so the Dec 20 move loses nothing.
In scope: buddies ("Also needs it"), friends with search and the picker, the blue check ("synced from this
Peloton account"), the Saturday group ride card (countdown, RSVPs, Discord links), Graph ⚡ (Saved power and
Strava), Recent rides, Max HR; Jim's admin views (sign-ups and methods, who has connected Strava) behind Sean's
account_roles admin role and /rpz/admin; feedback to a Discord channel (docs/target/DATA.md §2). Close every "coming in D" line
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
Merge MR E. Read MERGE.md ("Data migration", "Phases to come"), then docs/target/DATA.md §2, §4, ROUTES.md §5, and
docs/beta/OPERATIONS.md "Releasing Rides Sync". This is MR E of the Dec 10 schedule.
Goal: beta riders move to sourdoughrides.com on Sun Dec 20 with no re-sync.
In scope: an import script in Sean's repo (code only: the export never goes into git or chat) that maps rider_id
→ account_id, keeps sign-in identities, Peloton ids and blue checks, completions, hand marks, friends, Strava
links (re-encrypted), saved power, and drops email/usage/admin; counts and three riders spot-checked; rollback
steps; staging dry run Dec 18-19; the Dec 20 run book for Sean (import on prod, RPZ_SIGNIN on). In rpz-worker and
redditpz: a read-only switch and a banner pointing to sourdoughrides.com; Rides Sync VERSION 8 pointed at
sourdoughrides.com (bookmarklet and Shortcut rebuilt; I re-share the Shortcut and give you the new link);
announcement drafts (Discord, Reddit). Also the tester-only opening and the trial import into production
(MERGE.md "4. Data move"): validators on production Dec 18-19, everyone Dec 20 (Jim, Dec 11).
Out of scope: schema or API changes beyond what the import needs; new features.
Start with a short plan before any code. Ask me anything the docs don't settle; don't guess.
Run the checks in each repo; push to Sean's repo with the commits API only after they pass. Follow the
end-of-session steps in CLAUDE.md, and draft the MR text, but don't open the MR or push the beta switch until I say so.
Run `/mr-ready` before drafting the MR text.
```

## G. Polish after the move, Dec 21-Jan 3 (one per session)
```
Merge MR G. Read MERGE.md, then the docs/target/ section for the area (MERGE.md "Target docs: reading map").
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
Merge MR F. Read MERGE.md, then docs/target/DATA.md §4 and docs/beta/ARCHITECTURE.md "Database schema"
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
Feature 11. Read docs/beta/ARCHITECTURE.md "Database schema" and "Sync", and docs/target/DATA.md §2.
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
Feature 12. Read docs/beta/ARCHITECTURE.md "Hand marks, Strava, Max HR" and docs/target/DATA.md §2 and ROUTES.md "Strava as built".
Goal: when Strava connects reach 900, ask Strava to raise Jim's app above its 999 athletes (MR B kept Jim's app,
moving its callback domain to sourdoughrides.com on Dec 20).
In scope: the application text, screenshots list, privacy/brand checks.
Out of scope: code.
Start with a short plan before any drafting.
Follow the end-of-session steps in CLAUDE.md.
```

## Feature 13: Program Designer
```
Feature 13. Read MERGE.md and docs/target/ROUTES.md §1.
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
