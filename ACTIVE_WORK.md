# Active work

<!-- Always loaded (imported by CLAUDE.md): keep under 3 KB. Update at the end of every session.
     Done items older than a week move to docs/HISTORY.md; answered questions become docs/DECISIONS.md entries. -->

As of Fri Dec 11, 2026 (MR states checked on GitLab).

**Mode:** beta freeze from Dec 11: fixes only in the beta; new work goes to Sean's site. Riders move to
sourdoughrides.com on Sun Dec 20; Program 30 starts Mon Jan 4, 2027.

## Now

Merge board: https://claude.ai/artifact/MST2qu1tkTdJvVbuTS4xk6 (MERGE.md "Merge board").
Every MR to Sean's worker runs `/mr-ready` before its MR text (docs/DECISIONS.md).

## Next

- **C2** · **MR !63 opened Dec 12** (head 87f98d4f, on main after !61; text `merge/mr-c2-progress-pages.md`).
  Waiting on Sean's review. Asked on !63 (Dec 12): at deploy, migration 0006 on staging and `P29` →
  `rpz-29`, so Jim can try the tiles on staging

Full schedule: FEATURES.md.

## Waiting on

| Feature | Goal | Waiting on | Size |
|---|---|---|---|
| Strava test on staging | Staging set to Jim's app (Sean, Dec 12; set-up check passes). Next: a test window with D's connect button, or E's dry run (MERGE.md) | Jim | S |
| Strava follow-ups (#61) | Sean's issue from the !60 review (FEATURES.md 15) | Sean: who builds them | S-M |
| Synced from Peloton: beta test | Beta riders update Rides Sync (Dec 10 Shortcut link is in) and sync; check blue checks and a real Peloton rename | Beta riders | S |
| Beta announcement | Open the beta to more RPZers (drafts ready: announcement + pinned how-to) | Blake's OK | S |
| Sign-in on sourdoughrides.com | Live behind `RPZ_SIGNIN` in Sean's staging | Sean turns on prod at merge | — |
| Phase 2a follow-ups | !54 (merged Dec 8). Left with Sean: per-visitor limit on `/power-on` (deferred), baseline figures, one 30+-ride sync on staging (25-ride insert vs D1's 100-value limit) | Sean | S |

## Open questions

- None.

## Done this week

- Dec 12: MR C2 (!63) opened: progress pages, both !61 reviews' rest, in Sean's MR template
- Dec 11: MR C1 (!61) merged by Sean (dd4f3a45), with his fixes for both reviews' blockers (79ea945d, f61948ab)
- Dec 11: C2 built: Program pages with progress (Option B), `/challenges` pages, hand marks, `site_program` (0006),
  forwarding; 81/81 breaks caught; pushed, MR not opened
- Dec 11: Max HR from Peloton confirmed (laptop sync). Beta fix: deleting Max/FTP no longer saves a stray
  digit, empty clears (redditpz ffaec75, on main Dec 11)
- Dec 11: MR C1 (!61) opened (shared script, Settings, sync in parts, handoff with a first-sync question, Help, Privacy);
  docs/target/SOURDOUGH.md split into ROUTES, DATA, COSTS
- Dec 11: Settings and Help outline approved (MERGE.md 3. UI); device types added to FEATURES.md (16)
- Dec 11: Beta fix live: every rider can connect Strava (redditpz 6e023a3); a refused connect shows no number
- Dec 11: MR B (!60, Strava) merged (Sean's fix 1a24774a); `/mr-ready` added
- Dec 10: MR A (!59) merged; Synced from Peloton live in the beta (Rides Sync v7); schedule A-G; docs in layers
