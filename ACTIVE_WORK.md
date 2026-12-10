# Active work

<!-- Always loaded (imported by CLAUDE.md): keep under 3 KB. Update at the end of every session.
     Done items older than a week move to docs/HISTORY.md; answered questions become docs/DECISIONS.md entries. -->

As of Thu Dec 10, 2026 (MR states checked on GitLab).

**Mode:** beta freeze from Dec 11: fixes only in the beta; new work goes to Sean's site. Riders move to
sourdoughrides.com on Sun Dec 20; Program 30 starts Mon Jan 4, 2027.

## Now

**B · MR 2c Strava Connect** on Sean's worker: **!60 opened Dec 10**, no action from Sean yet (branch
`claude/rpz-strava`, 1938ddcc). Next step: answer Sean's review when it comes (MERGE.md, docs/target/SOURDOUGH.md §3
"Strava as built", `merge/mr-2c-strava.md`).

## Next

- **Settings and Help outline**: draft out Dec 10 (link in MERGE.md 3. UI). Jim marks it up (Q1-Q8); then the
  approved outline goes into MERGE.md 3. UI.
- Beta fix: Strava open to every rider (PROMPTS.md; built Dec 8 as redditpz 7d0bd11, never merged: start from it)
- **C** · Front end, core (Dec 13-15); first split docs/target/SOURDOUGH.md (FEATURES.md "Docs upkeep")

Full schedule: FEATURES.md.

## Waiting on

| Feature | Goal | Waiting on | Size |
|---|---|---|---|
| MR B (!60) Strava Connect | Review and merge | Sean | — |
| Strava test on staging | Test Strava app (callback = staging host); then staging vars/secrets after !60 | Jim, then Sean | S |
| Synced from Peloton: beta test | Beta riders update Rides Sync (Dec 10 Shortcut link is in) and sync; check blue checks and a real Peloton rename | Beta riders | S |
| Beta announcement | Open the beta to more RPZers (drafts ready: announcement + pinned how-to) | Blake's OK | S |
| Max HR from Peloton | Confirm Peloton's field names fill the Max box | Jim syncs with the v5 bookmark | S |
| Sign-in on sourdoughrides.com | Live behind `RPZ_SIGNIN` in Sean's staging | Sean turns on prod at merge | — |
| Phase 2a follow-ups | MR !54 merged Dec 8 (bdb1e4de), live on staging (Dec 8). Left with Sean: per-visitor limit on `/power-on` (deferred), baseline figures, one 30+-ride sync on staging (25-ride insert vs D1's 100-value limit); his staging preview build of 08baeb36 showed Failed | Sean | S |

## Open questions

- E: dates for the tester waves (the Dec 9 notes had ~Dec 21 / ~Dec 28 / Jan 4, before the move date became Dec 20). (Jim)
- Name reclaim (MERGE.md "Open plans"): allow claimed duplicates at all, or only after an admin looks? Forced
  rename or automatic suffix for the loser? Tell friends who listed the loser? (Jim)

## Done this week

- Dec 10: MR A (!59, Synced from Peloton on Sean's worker) merged; MR B (!60, Strava) opened
- Dec 10: Synced from Peloton live in the beta with Sean's Dec 10 rules (Rides Sync v7, Dec 10 Shortcut link)
- Dec 10: MR schedule A-G agreed; beta freeze from Dec 11
- Dec 10: docs reorganized into layers
- Dec 9: !56 (buddies, friends, group ride) and !57 (2b follow-ups) merged
- Dec 8: !54 (rider routes) and !55 (rows-read scenarios) merged
