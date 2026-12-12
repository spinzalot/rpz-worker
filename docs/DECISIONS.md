# Decisions

Why things are the way they are: each product, architecture and merge decision with its date, who made it and
the reason. Search it (grep a date, tag or word); never loaded at startup.

Rules for this file:
- Newest last. Never change an old entry's decision: add a new entry that says what it replaces.
- The rule that results from a decision lives in CLAUDE.md, docs/beta/ARCHITECTURE.md, docs/target/ (ROUTES, DATA, COSTS)
  or MERGE.md; the entry here keeps the date, who and why.
- Open questions live in ACTIVE_WORK.md until answered; then they become an entry here.
- Entries up to Dec 10, 2026 are the old MERGE.md log, word for word, so their references point to where things
  were then: "lessons below" = docs/target/SOURDOUGH.md §5, "PROMPTS.md Feature 15" = docs/PROMPTS_ARCHIVE.md,
  the schedule = FEATURES.md. New entries use this format:

```
- **Dec 10** · Sean · [merge][identity] The decision. Why: one line. Replaces: <entry>, if any.
  Rule lives in: <file § section>.
```
Tags: `[product] [privacy] [identity] [data] [cost] [ui] [merge] [process]`.

## Log (moved from MERGE.md, Dec 2-10)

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
- Dec 6: Sean's answers to the open questions:
  1. One route per action; base stays `/rpz/api`. Use his cookie session; drop the body token. `/power-on` CORS OK.
  2. `account_id` is `crypto.randomUUID()`; (provider, subject) lives in `identities` (PK), CHECK google/discord. Migration looks riders up there, else inserts account + identity.
  3. Rider profile in a separate table keyed by account_id, ON DELETE CASCADE; /privacy updated for whatever is stored.
  4. Challenge/class lists start as RPZ_DB tables, derived from his tables later; filter definitions need allow-listed fields, plan and rows read.
  5. Saved power (HR/cadence included) fine in D1 as-is.
  6. Buddies: snapshot row per challenge, rebuilt on sync (not on read), replaces the cache.
  7. Feedback to a Discord channel (his contact form too). Usage: neither (his Claude infers cost from the MR). Jim gets the admin role (roles being built). Strava app stays Jim's.
- Dec 6 (Jim, phase 1 schema): keep our table names in RPZ_DB (profile table `riders`, keyed by `account_id`);
  every rider table cascades from `accounts` (friends on both columns); `riders` drops `email`, `buddy_opt_in`
  (folded into `visibility`, default `Nobody`) and `status`; `joined_on` → `created_at`. Other columns keep
  their names. `classes`, `manual`, `buddies_snapshot` cascade from `challenges`.

- Dec 8, MR !54 review (Jim): `/power-on` keeps `fresh` (dropping it would need a Rides Sync release for a
  small edge case); ask Sean for a per-visitor (IP) limit on `/power-on` only, e.g. 30 a minute, by a Cloudflare
  rule or in code, his choice (Sean deferred it at merge; not done yet). No limits on the signed-in `POST /sync` and `POST /power`. `/join`'s `sharedName`
  says only that another account uses the name (no count, no sign-in method); the page says "if that's you, sign
  in the way you did before and link this one".
  The rows-read table gets a committed tool: RPZ scenarios in Sean's `npm run measure:rows`, in a small MR before 2b
  (2b's snapshot cost question needs numbers Sean can rerun).
  "Ported unchanged" is now checked: `scripts/compare-match-port.ts <merged worker dir>` runs this repo's
  match.ts/dates.ts and the port on the same random input (Dec 8: 13,000 files, ~830k comparisons, no differences).
- Dec 8 (Jim, for the UI phase): the Progress page switches (Saturday ride card, Recent rides; shown by default)
  live in Settings › Classes on sourdoughrides.com. Rides Sync on iPhone/iPad is the Shortcut only (most iOS riders
  are expected to use it); the bookmark stays for Chrome on computers; the CSV download stays as the backup.
  The beta keeps its current Sync panel and Settings until cutover.
- Dec 9 (Jim): **Verified by sync**, a follow-up after !57 (FEATURES.md). Typed Peloton usernames can be squatted:
  the picker covers several holders of a name, not a squatter who joins first. Rides Sync already reads Peloton's
  `/api/me` (`me.id`, `me.username`) on Peloton's own site. Design:
  - A sync carrying `me.id` and `me.username` whose name matches the account's typed name (case ignored) marks the
    account verified and stores the Peloton user id (new column; privacy page names it when it ships).
  - The first verified sync takes Peloton's exact casing of the name.
  - Later syncs of a verified account follow renames: same Peloton id, new name → the stored name updates (friend
    lists point at accounts, so they follow). A rename never takes a name another verified account holds: keep the
    old name and flag it.
  - A **blue** check on the rider's name chip (friends, search, buddies, picker); green ✓ already means a ridden
    class and gray ✓ a hand mark.
  - Adding by name: exactly one verified holder → add it, no picker; none verified → add as today, marked "not
    verified yet"; several holders → the picker shows the checks.
  - Two accounts with the same Peloton id are one person (Google + Discord): offer to link them.
  - Limit: the server trusts what the browser sends, so a determined rider could forge a sync; it raises the bar
    from typing a name to forging a request, enough for this community. Invite links (send a friend a link over
    Discord) only if sign-ups open beyond the community.
- Dec 10, **Sean's answers on verified by sync** (they override the Dec 9 design where they differ):
  - Schema: `riders.peloton_user_id`, nullable, with a **partial unique index** (where not null).
  - **Linking two accounts needs a sign-in to both.** The id comes from the browser and can be forged; a forged id
    must never be enough to merge into someone's account. A shared id may only *suggest* linking.
  - **A sync claiming an id another account holds: the newer sync wins**; the other account loses its id and its
    check. (Refusing would let one forged sync lock the real rider out for good.)
  - Wording: the check, Help and Privacy say **"synced from this Peloton account"**, never "verified identity".
  - Same MR: **`/power-on` looks riders up by Peloton id** (Rides Sync sends it); keep the username lookup for older
    Rides Sync versions until they're gone.
  - Follow-an-RPZ-account check: left until forged syncs are a real problem.
  - Where: its own MR on Sean's worker (not inside 2c's Strava/admin MR), with the server parts; the page parts go
    with phase 3. The beta gets it first (PROMPTS.md Feature 15), with the same rules.

- Dec 10: the beta follows Sean's answers (newer sync takes a shared id, `/power-on` by id, "synced from this Peloton
  account" wording); beta rules and lessons below. Internal names stay `verified`/`verified_on` in the beta; Sean's
  worker uses `synced`.
- Dec 10 (Jim), **MR schedule**: about one MR a day (holidays may slow it); users move on Dec 20, the start of the
  two weeks between programs, with Sean's site caught up to the beta first. A 2c-2 Synced from Peloton (Dec 10);
  B 2c Strava Connect + a port checklist of every beta action (Dec 11-12); Settings and Help outline, no MR (Dec 12);
  C phase 3a front-end core (Dec 13-15); D phase 3b social, graphs and beta parity (Dec 16-17); E user migration
  (staging dry run Dec 18-19, prod Dec 20); G polish (Dec 21-Jan 3); F Program 30 classes (~Dec 28, class list after
  Christmas). Details: FEATURES.md "Merge schedule".
  - Settings and Help are reorganized and reworded on Sean's site (outline first, Jim marks it up), not in the beta.
  - Android gets its own Sync steps in C and tuning with Foof in G.
  - iPhone/iPad on Sean's site: the Shortcut only, no bookmarklet (Dec 8, kept).
  - Admin views and feedback move from 2c to D. The beta freezes from Dec 11 (fixes only) and goes read-only on Dec 20.

- Dec 10 (Jim), MR A choices: the add-friend picker's old `synced` (has synced rides) is renamed `rides`, and
  `synced` means synced from the Peloton account; friend search answers `[{username, synced}]` objects (no page
  reads it yet, so no strings-plus-list as in the beta).
- Dec 11 (Jim), MR B choices: Strava cap 999 enforced by the server (not 10, nobody exempt); connect as a server
  start/callback with a state cookie; the Strava app's callback domain moves at the user move (Dec 20); account
  delete revokes Strava access (best effort). Admin feedback list/delete are dropped (the Discord channel is the list).

## Decisions that were recorded elsewhere (moved Dec 10)

- **Undated** · Jim · [privacy] No passwords, ever; Jim's email stays private. Rule lives in: CLAUDE.md
  "Rules for every task".
- **Undated** · Jim · [product] Reddit sign-in deferred: Reddit's approval is unlikely. If it ever lands, Sean's
  `identities` provider CHECK (google/discord) must be widened. Listed in: FEATURES.md "Deferred".
- **Undated** (see also Dec 3 above) · Jim · [product] 6/9-week ones are "Programs", library ones "Challenges" (admins care about the
  difference). Rule lives in: CLAUDE.md "Rules for every task".
- **Dec 5** · Jim + Sean · [ui] Program page UI: Option B, split view, top bar on program pages (see the Dec 5
  mockup answers above).
- **Dec 8** · Jim · [cost][merge] Buddies (MR 2b): each write updates only the writer's entry of
  `buddies_snapshot`, not a full rebuild (Sean's Dec 6 plan). Why: at 1,000 riders up to ≈ 37B rows read a month
  rebuilding on every write vs ≈ 160M updating entries. Ship with the view's CPU as is and revisit at 400 riders
  sharing one challenge (bit sets or a cached view); the MR asked Sean first to confirm entry updates over his
  Dec 6 plan, and he merged it (!56, Dec 9). Replaces: Dec 6 "rebuilt on sync" (answer 6 above). Rule lives in:
  docs/target/SOURDOUGH.md "Buddies snapshot as built". Old plan: docs/HISTORY.md.
- **Dec 10** · Jim · [process] Documentation split into layers: CLAUDE.md (imports ACTIVE_WORK.md) always loaded;
  FEATURES.md and MERGE.md by task; docs/ for reference and history. Why: a merge session loaded ≈ 22-25k tokens of
  docs before starting; now ≈ 6.5k. Rule lives in: CLAUDE.md "Where to read next" and "End of session".
- **Dec 10** · Jim · [merge][process] MR E also holds the tester-only opening (`RPZ_SIGNIN` testers, invite link,
  waves) and a trial import into production before testers start, run again at cutover (both from the Dec 9 notes on
  branch `claude/happy-newton-tbogq2`, never merged). Wave dates to set in E's plan. Still open: testing Strava end to
  end before Dec 20 (a test Strava app on staging). Plan lives in: MERGE.md "4. Data move".
- **Dec 10** · Jim · [merge] Test Strava end to end on staging with a separate test Strava app before Dec 20 (the
  Dec 9 plan's idea). Why: otherwise Strava on sourdoughrides.com is first tried on move day. Production still gets
  only Jim's app on Dec 20. Replaces: "Still open" in the entry above. Plan lives in: MERGE.md "Strava test on staging".
- **Dec 11** · Jim · [process][merge] Every MR to Sean's worker runs `/mr-ready` before its MR text is drafted:
  a reviewer pass (`/code-review high`, `/security-review`, or Sean's `/review-mr` if he shares it), a failure
  table for each outside call, every condition broken, every written claim checked, an outside-service checklist.
  Why: Sean's review of !60 found 10 suggestions and 3 nits after our 27 chosen breaks all passed. They fell into
  four kinds: outside failures mapped to the wrong outcome (a 429 read as "full", a refused refresh as 502, a
  key change as a 500); conditions we never broke (the bare-403 check); written claims no test held ("+2 rows",
  "disconnect 503s"); outside-service habits (state tied to the session, a per-rider limit on a shared quota,
  revokes in waitUntil). A skill, not CLAUDE.md, because it is needed only before an MR, so it costs nothing at
  startup. Rule lives in: `.claude/skills/mr-ready/SKILL.md`; triggered from MERGE.md "Working in Sean's repo" and
  the C-G prompts.
- **Dec 11** · Jim · [ui][merge] Settings and Help outline approved (all suggestions Q1-Q7): Sync set-up moves into
  Settings › Syncing (long-press ↻ opens it); Ride notes join Settings › Classes, renamed 🧠 Tips and ℹ️ Background;
  FTP and Max heart rate also in Settings › Graphs (per device); Feedback is a form posting to Discord, in Help;
  Help drops the iPhone "Peloton Download" shortcut; Help adds "Track your progress" and "Something wrong?" to the
  five tasks. Why: one place per task, settings riders couldn't find from Settings. Foof: no further Android
  issues yet. Plan lives in: MERGE.md "3. UI".
- **Dec 11** · Jim · [merge][ui] MR C is two MRs: **C1** (shared script `public/js/rpz.js`, sync in parts, join,
  Settings › Syncing, Classes and Account, Help, Privacy) and **C2** (Program page Option B, Challenges pages,
  grid, lists, hand marks). Rides Sync lands on the fixed page `/programs#pz=…` (a small inline loader there loads
  the script only for a handoff); from C2 it forwards to the last viewed program or challenge page. Sean's programs
  get a nullable `challenges.site_program` (his friendly name; a `migrations-rpz` migration in C2) to link a
  Program to its page. Why: one reviewable MR a day; a fixed landing address Rides Sync never has to change; the
  link column keeps Sean's names out of the rider tables. Plan lives in: MERGE.md "Phase status"; docs/target/ROUTES.md "MR C1 as built".
- **Dec 11** · Claude (C1 review) · [ui][privacy] The client script is one static, versioned file (`?v=` = first 12 hex
  of its SHA-256, cached a year), not inline per page. A Rides Sync handoff asks whether to sync from Peloton account X
  once, before the first sync that would tie the account to a Peloton id (anyone can link to `/programs#pz=…`); the
  rides stay in the tab until the sync goes through. The whole-history ask compares Rides Sync's cutoff with the last
  sync, not the newest matched ride (the beta asked riders between programs every time). Why: one billed request
  per browser per version; a crafted link could otherwise tie a not-yet-synced account to someone else's Peloton id.
  Rule lives in: Sean's README "RPZ pages"; docs/target/ROUTES.md "MR C1 as built".
- **Dec 11** · Jim · [ui][merge] Library Challenges get their own pages in C2: `/challenges` (the list) and
  `/challenges/<id>` (one challenge: tiles, class list, hand marks; no calendar, which only Programs have). Kept thin
  so Feature 11 (challenges defined by a rule/filter instead of a hand list) can swap the class source later without
  moving any address. Why: filter challenges carry more than the tiles (the rule in words, a list that grows as classes
  air) and may become many, which a picker on one tile page doesn't scale to. Still open for Feature 11: a Challenge as
  a saved search on Sean's class browse page, with progress on top (decide with Sean then). Rule lives in: MERGE.md
  "3. UI"; FEATURES.md C2 and 11.
- **Dec 11** · Jim · [merge] Tester waves for E: **validators on production Dec 18-19** behind the `testers` gate
  (`RPZ_SIGNIN` testers, invite link, roles by hand), after a trial import into production; **everyone on Dec 20**
  (`RPZ_SIGNIN` on, the import run again, beta read-only). Why: the move date became Dec 20, so the Dec 9 waves
  (~Dec 21 / ~Dec 28 / Jan 4) would leave beta riders nowhere to sync; production (not staging) so validators test
  Rides Sync v8 and the new Shortcut for real. Cost: E builds the gate; the import must be safe to run twice.
  Replaces: the Dec 9 wave dates. Rule lives in: MERGE.md "4. Data move".
- **Dec 11** · Jim · [identity] Name reclaim is not built: leave shared names as built on Sean's site (shared names
  allowed, Dec 7; the newer Rides Sync sync wins the id and the check, Dec 10). Why: nobody can be locked out there,
  and the beta (frozen) has no duplicates to carry over. Revisit at the first real case. Plan lives in: MERGE.md
  "Open plans"; FEATURES.md 2.
- **Dec 11** · Jim · [merge] No test Strava app: staging uses Jim's app (298650) for a short test window, with the
  callback domain switched to the staging host and back to `spinzalot.github.io`. Why: a new developer app needs a
  second, paid Strava account; the callback domain only matters to new connects, so beta riders already connected
  keep working. Staging disconnect/delete also end that athlete's beta connection; E's dry run refreshes only Jim's
  token. Replaces: Dec 10 "separate test Strava app". Plan lives in: MERGE.md "Strava test on staging".
- **Dec 11** · Jim · [merge][ui] C2 plan: signed-out visitors on `/challenges` pages see the class lists without
  progress (pages cached for everyone); the mockup's "My programs" ☰ item and pinned program on /programs wait for
  G; the 6 non-blocking findings of Sean's !61 review are C2's first commit, listed apart in the MR text; C2 is
  built in a fresh session. Why: visitors can browse like Sean's program pages; forwarding already returns riders to
  their program; one of the findings (parts measured in characters, not bytes) can drop rides. Plan lives in:
  PROMPTS.md C.
- **Dec 12** · Jim · [product][data][merge] The RPZ Planner's back end goes in rpz-worker as its own module
  (`src/planner/`) with its own D1 (PLANNER_DB, `rpz-planner`), refreshed by hand from a copy of Sean's database;
  its page in the public spinzalot/rpzplanner. Port only, no new features. Why: the designers need it before the
  merge, and every planner data read sits behind one `/catalog` contract that Sean's own DB can serve later.
  Real data loads only after Sean's OK to host it on Jim's account. Rule lives in: docs/planner/PLANNER.md.
- **Dec 12** · Claude (Jim's plan OK) · [identity][cost] Planner access reuses RPZ Challenges' `rpz1.` session (sent as
  `Authorization: Bearer`); the allowlist `planner_admins` is keyed by the session's `riderId`, so the check is one
  HMAC plus one PLANNER_DB key read, no RPZ_DB read; a 403 shows the rider's own id so designers can send it to Jim.
  The catalog's ETag and cache key are snapshot **plus loaded_at**, not the snapshot alone as HANDOFF.md suggested.
  Why: a refresh can add a program without changing any class's `updated_at`, and the old tag would hide it. The
  catalog is built as a string with the stored JSON columns spliced in (2.3 ms vs 6.4 ms to parse and re-serialize
  1,500 classes). Rule lives in: docs/planner/PLANNER.md "API".
