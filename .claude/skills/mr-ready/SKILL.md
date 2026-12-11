---
name: mr-ready
description: Pre-MR checklist for work on Sean's worker (merge MRs C-G and any later MR there). Use before drafting the MR text or asking Jim to open an MR in Sean's repo. Reviewer pass, failure table for outside calls, break every condition, check every written claim, outside-service checklist.
---

# /mr-ready: before Sean sees the MR

Why: Sean reviews every MR with his own `/review-mr` and mutation checks. On !60 (Strava) he found 10
suggestions and 3 nits our own checks missed (docs/DECISIONS.md, Dec 11). Do every step on the final branch
tree, fix what it finds, then draft the MR text. His AGENTS.md "Test the failure" rule applies throughout.

Work on the local copy of the branch (the files you push with the commits API); never paste Sean's code
outside his repo.

## 1. Reviewer pass
- Run `/code-review high` and `/security-review` on the branch diff against Sean's `main` (or Sean's
  `/review-mr` if he has shared it: MERGE.md "Working in Sean's repo").
- Fix every finding, or write in the MR text why it stays. Sean should find nothing we could have found.

## 2. Failure table for every outside call
For each call to an outside service (Strava, Peloton, Discord, …), list what the rider sees for each row and
point to the test that proves it:

| Their answer | Route answers | Rider sees | Test |
|---|---|---|---|
| 400 · 401 · 403 · 404 · 429 · other 5xx | | | |
| timeout · thrown error (network, bad JSON) | | | |
| our next step throws after their side effect (store fails after a token trade) | | | |
| a key or secret changed (sealed data won't open) | | | |

No row may end as an unhandled 500 or a wrong outcome (e.g. a 429 read as "full"). Match on the documented
field, not a loose text pattern.

## 3. Break every condition
- Every `if`, pattern, status check, guard and filter in the new code, not a chosen list: change it (flip,
  drop, widen the pattern) and run the tests. Count breaks and catches for the MR text.
- A break that still passes means a missing test, or a claim that has to come out of the MR text/README.

## 4. Check every written claim
- Every sentence in the README, code comments and MR text that states behaviour, cost or a figure: point to
  the test or to a figure measured in Sean's repo (`npm run measure:rows`, his bench scripts), per case
  (e.g. "+2 rows" vs "+1 for an account without a link").
- Dates on figures are the day they were measured. A rule shared by several routes gets one looping test
  over all of them (e.g. "every Strava route answers 503 until set up", disconnect included).

## 5. Outside-service checklist
- OAuth `state` bound to the session (HMAC of the session hash, or a `__Host-` cookie), not only a cookie.
- A per-rider limit on any shared quota (Strava: ~100 requests / 15 min and 1,000 / day for the whole app).
- Slow best-effort cleanup (revokes, webhooks) in `executionCtx.waitUntil`, not awaited by the rider.
- Outside ids that should be unique are UNIQUE, or the overlap is written down (one athlete on two accounts).
- Every list query has a fixed sort with its `LIMIT`; no `env` casts around `Env`; sealed data carries a key id
  or the rotation cost is written down.

## Done when
All five pass. Then draft the MR text (findings-first, short bullets, one claim per bullet; Co-Authored-By
only, no session link: MERGE.md), with the break count and the failure table summarised.
