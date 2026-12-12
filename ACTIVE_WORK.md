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

- **C1** · MR !61: Sean reviewed Dec 11 and fixed both blockers himself (79ea945d); 6 non-blocking suggestions
  open (MERGE.md "Phase status"); waiting on his merge
- **C2** · Progress pages: plan agreed Dec 11 (PROMPTS.md C, DECISIONS "C2 plan"); build in a fresh session on
  !61's branch, first commit = the 6 !61 findings

Full schedule: FEATURES.md.

## Waiting on

| Feature | Goal | Waiting on | Size |
|---|---|---|---|
| Strava test on staging | Sean sets staging to Jim's app (id, secret, staging key; no test app, MERGE.md); then a test window in D or E | Sean, then Jim | S |
| Strava follow-ups (#61) | Sean's issue from the !60 review (FEATURES.md 15) | Sean: who builds them | S-M |
| Synced from Peloton: beta test | Beta riders update Rides Sync (Dec 10 Shortcut link is in) and sync; check blue checks and a real Peloton rename | Beta riders | S |
| Beta announcement | Open the beta to more RPZers (drafts ready: announcement + pinned how-to) | Blake's OK | S |
| Sign-in on sourdoughrides.com | Live behind `RPZ_SIGNIN` in Sean's staging | Sean turns on prod at merge | — |
| Phase 2a follow-ups | !54 (merged Dec 8). Left with Sean: per-visitor limit on `/power-on` (deferred), baseline figures, one 30+-ride sync on staging (25-ride insert vs D1's 100-value limit) | Sean | S |

## Open questions

- None.

## Done this week

- Dec 12: Privacy "Who sees what" clarified (progress only yours; Who can see me starts at Just me), Help to match
  (redditpz 0e9487c on the session branch, not yet on main)
- Dec 12: testers plan parked on main (FEATURES 17: admin On/Test/Off chips + testers picker; raise with MR E)
- Dec 11: Charlotte's 60 min PZE added to CW-PZ (migration 0023); Jim confirmed it in the beta Dec 12
- Dec 11: Max HR from Peloton confirmed (laptop sync). Beta fix: deleting Max/FTP no longer saves a stray
  digit, empty clears (redditpz ffaec75, on main Dec 11)
- Dec 11: MR C1 (!61) opened (shared script, Settings, sync in parts, handoff with a first-sync question, Help, Privacy);
  docs/target/SOURDOUGH.md split into ROUTES, DATA, COSTS
- Dec 11: Settings and Help outline approved (MERGE.md 3. UI); device types added to FEATURES.md (16)
- Dec 11: Beta fix live: every rider can connect Strava (redditpz 6e023a3); a refused connect shows no number
- Dec 11: MR B (!60, Strava) merged (Sean's fix 1a24774a); `/mr-ready` added
- Dec 10: MR A (!59) merged; Synced from Peloton live in the beta (Rides Sync v7); schedule A-G; docs in layers
