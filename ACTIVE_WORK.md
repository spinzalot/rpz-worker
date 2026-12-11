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

- **C1** · built Dec 11 (MERGE.md "Phase status"); open the MR on Jim's go, then refresh the merge board
- **C2** · Progress pages (Dec 13-15): Program page Option B, Challenges, grid, hand marks, `site_program`, forwarding

Full schedule: FEATURES.md.

## Waiting on

| Feature | Goal | Waiting on | Size |
|---|---|---|---|
| Strava test on staging | Jim makes the test Strava app (callback = staging host); then Sean sets the staging vars/secrets (!60 merged) | Jim, then Sean | S |
| Strava follow-ups (#61) | Sean's issue from the !60 review (FEATURES.md 15) | Sean: who builds them | S-M |
| Synced from Peloton: beta test | Beta riders update Rides Sync (Dec 10 Shortcut link is in) and sync; check blue checks and a real Peloton rename | Beta riders | S |
| Beta announcement | Open the beta to more RPZers (drafts ready: announcement + pinned how-to) | Blake's OK | S |
| Max HR from Peloton | Confirm Peloton's field names fill the Max box | Jim syncs with the v5 bookmark | S |
| Sign-in on sourdoughrides.com | Live behind `RPZ_SIGNIN` in Sean's staging | Sean turns on prod at merge | — |
| Phase 2a follow-ups | !54 (merged Dec 8). Left with Sean: per-visitor limit on `/power-on` (deferred), baseline figures, one 30+-ride sync on staging (25-ride insert vs D1's 100-value limit) | Sean | S |

## Open questions

- C2: where do library Challenges live on sourdoughrides.com (their own `/challenges` pages, or with the
  programs)? Skipped Dec 11; needed before C2. (Jim)
- E: dates for the tester waves (the Dec 9 notes had ~Dec 21 / ~Dec 28 / Jan 4, before the move date became Dec 20). (Jim)
- Name reclaim (MERGE.md "Open plans"): allow claimed duplicates at all, or only after an admin looks? Forced
  rename or automatic suffix for the loser? Tell friends who listed the loser? (Jim)

## Done this week

- Dec 11: C1 built (shared script, Settings, sync in parts, handoff with a first-sync question, Help, Privacy);
  docs/target/SOURDOUGH.md split into ROUTES, DATA, COSTS
- Dec 11: Settings and Help outline approved (MERGE.md 3. UI); device types added to FEATURES.md (16)
- Dec 11: Beta fix live: every rider can connect Strava (redditpz 6e023a3); a refused connect shows no number
- Dec 11: MR B (!60, Strava) merged (Sean's fix 1a24774a); `/mr-ready` added
- Dec 10: MR A (!59) merged; Synced from Peloton live in the beta (Rides Sync v7); schedule A-G; docs in layers
