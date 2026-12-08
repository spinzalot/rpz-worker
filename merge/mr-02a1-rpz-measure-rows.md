<!-- MR description for Sean's repo, branch claude/rpz-measure-rows → main (commit cf9e0a01, one commit on bdb1e4de).
     Title: "measure:rows --rpz: the RPZ rider routes' rows read, reproducible"
     Opened as MR !55 on Dec 8; merged Dec 8 (2d6cf035) after Sean's fix commit a1acd21e (he also rewrote this text). `check` and `test:all` passed locally on the identical tree (1,651 pool tests,
     163 Node tests, script tests); no Workers Builds status has reached GitLab since Dec 3.
     Figures: `npm run measure:rows -- --rpz --riders 50,300,1000`, 2026-12-08, Node 22, wrangler 4.124. -->
## What and why

!54's review asked for a way to rerun the RPZ rider routes' rows-read table, which was measured once with a test
that was never committed. This adds the RPZ rider routes to `npm run measure:rows`:

```bash
npm run measure:rows -- --rpz                              # every RPZ rider route, 300 synthetic riders
npm run measure:rows -- --rpz --riders 50,300,1000         # each rider count, then a summary across them
npm run measure:rows -- --rpz --only sync --plan           # some scenarios, with their plans
npm run measure:rows -- --rpz --sql "select … from …"      # a draft statement against the seeded RPZ_DB (2b)
```

- **Throwaway data only.** For each rider count the script makes a temporary directory, applies
  `migrations-rpz/` to a local RPZ_DB there, seeds synthetic riders, measures, and deletes the directory. It
  never touches `.wrangler/state`, and `--persist-to`, `--ride`, `--program` and `--instructor` are refused with
  `--rpz`. All three counts take about 30 s.
- **The routes' own queries.** `scripts/lib/measure-rpz.ts` builds each scenario's round trips from the functions
  the routes call (`profileQueries`, `progressQueries`, `joinQueries`, `syncReadQueries` / `syncPlan` /
  `syncWriteQueries`, `savePowerQueries`, `powerOnQuery`, …). The sync runs the real CSV parse and match between
  its two trips, as the handler does.
- **Pinned to the routes, like the core scenarios.** `test/measure-rpz.test.ts` sends each scenario's request
  through `createApp()` with `recordingD1` on RPZ_DB, and fails unless the route sends exactly the scenario's round
  trips (SQL and parameters). That covers the few rules the scenario repeats from `rider-api.ts`: the sync's
  150-ride / 40-span limit for reading only nearby classes, `fromAt`, full vs partial. Changing the 40 in the
  scenario fails the two ordinary-sync tests. It also checks that the sync scenarios hit the cases they are
  named for (none new, 3 new in CW-PZ, 100 new, the last part returns the profile).
- **Repeatable.** Write scenarios first put back the state they start from (not measured), so a rerun gives the
  same figures and `--only` can pick any scenario.
- **Seed** (`seedRpz`, fixed random seed): 4 active challenges with 446 classes (36-class program; 250, 150 and 10
  class libraries), 15 type rules (8 grid columns), riders with a session, 300 matched rides each (rider 0:
  1,000), 5 hand marks, up to 5 friends, 5 saved rides; a third with a group-ride reply, 10 Strava links, and one
  account signed in but not joined. Friends and replies are there for 2b's buddies, friends and group-ride
  scenarios, which go in `RPZ_SCENARIOS` the same way.

Small changes to your files: `scripts/lib/measure-rows.ts` exports `planOf` and `formatSections` (split out of
`formatReport`, output unchanged), `Section` gains an optional `trips` (the sync's two round trips),
`selectScenarios` is generic, and `parseMeasureArgs` reads `--rpz` and `--riders`. `scripts/measure-rows.ts`
has the `--rpz` branch. README: "Measuring rows read" gains an RPZ part, and the RPZ **Routes** table now quotes
these figures and how to rerun them. No route, query or migration changes.

### The figures, and !54's table

Every scenario reads the same rows at 50, 300 and 1,000 riders. Rows read per request, as a 300-ride rider
unless named:

| Scenario | !54 | Now | Why they differ |
|---|---:|---:|---|
| `GET /profile?challenge=CW-PZ` (profile part) | 54 | 54 | — |
| the same, whole batch (with 250-class progress) | 1,365 | 1,356 | the progress part, below |
| `GET /progress/P29` (36 classes) | 210 | 206 | which classes the random rides hit (4 rows) |
| `GET /progress/CW-PZ` (250 classes) | 1,314 | 1,305 | the same (9 rows) |
| the two, for the 1,000-ride rider | — | 264, 1,818 | new: progress grows with the rider's rides of the challenge |
| `POST /join` | 64 | 51 first join, 61 second join | !54 measured a second join. 87c7652 (`sharedName` true/false) stopped reading `identities`: 63 on the pre-review code with this seed |
| `POST /settings`, `/challenge-view`, `/power-save` | 57, 66, 56 | 57, 66, 56 | — |
| `POST /manual` on / off | 7 / 6 | 7 / 6 | — |
| `POST /power` 1 / 5 rides | 27 / 47 | 27 / 47 | — |
| `GET /power/:workoutId` | 5 | 5 | — |
| `GET /power-on` (one holder) | "1 + 1 per holder" | 3 | !54 gave a formula; measured, one holder reads 3 rows |
| `POST /sync` ordinary, 30 rides, none new | 124 | 240 | 65 + about 4 rows per air-time range of the file's classes + 55 (the update, the profile). Here the 30 rides are of classes from 27 ranges over 3 years; !54's file fell in about one |
| the same, 3 new in a 250-class challenge | 1,426 | 1,534 | the same ranges: !54's is exactly 124 + 1,302 (that challenge's progress); here 240 + 1,302, less 8 (one range and 3 stored rides fewer in this file) |
| `POST /sync` part 1 of 2, 500 rides, none new | 547 | 1,492 | 490 + the rider's stored rides from the part's first ride on: 1,002 for the first part of a 1,000-ride history; !54's part started near the newest stored rides (about 57) |
| the same, 100 new | 1,864 | 3,409 | that range, plus the 1,000-ride rider's CW-PZ progress (1,917 here; 1,317 in !54) |
| `POST /sync` last part, 500 rides, 100 new | — | 2,864 | new: the newer half's stored rides (402), progress, the profile |

The 15 type rules matter: `profile`'s grid-order query reads each rule and each grid row (23 rows). With
`scripts/measure-rpz-db.mjs`'s 4 rules it reads 8, which would put profile at 39, settings at 42 and the power
switch at 41. Running the same scenarios on the pre-review code (667f41ce) gives the same figures everywhere
except join, so the review fixes changed no other route's rows read.

One correction to !54's estimate: a sync part reads the rider's stored rides from its first ride on (the
`completions` primary-key range, so a seek, not a scan). The first part of a full sync by a rider whose rides are
already stored reads all of them. A new rider has nothing stored yet, so their parts read almost none. A
re-sync when classes are added to a challenge reads about half of a rider's stored rides per part on average.
At 300 to 1,000 stored rides that adds a few thousand rows to a sync that happens rarely. The monthly figures
in !54 barely change: the ordinary sync is 116 rows more a day per active rider (about 2% of the 5.7k estimated).

## Cost (worker/AGENTS.md, "The budget")

- **Baseline:** None (no runtime change); the owner's dashboard figures are unchanged by this MR.
- **Worker requests:** None.
- **CPU:** None on any request. The script runs locally: about 30 s for 50, 300 and 1,000 riders, most of it
  seeding (300k rides at 1,000 riders).
- **Queries:** None added to any route. The script's queries run only on its own throwaway local D1. The figures
  for the routes are in the table above. `--plan` shows only these scans: `challenges` (4 rows; also as `ch`
  and in the challenge view's subquery), `type_rules` (15), the request's own JSON list (`json_each`) and an
  insert's `VALUES` list. Round trips per route
  unchanged: 1, sync 2 (1 for a non-final part with no new ride).
- **Writes:** None on any remote D1. The script writes only to its temporary local D1, then deletes it. The pool
  test seeds RPZ_DB (4 riders) and empties it afterwards.
- **Cache policy:** None (no route changes).
- **Crons and queues:** None.
- **Logs:** None.
- **R2:** None.
- **New D1 database, R2 bucket or queue:** None (the script's RPZ_DB is a local temporary copy of the existing binding).
- **New Cloudflare product, second Worker, or Workers Caching:** None.
- **New dependencies** and their bundle size: None. Scripts and tests only; nothing new in the Worker bundle.

## Core site

- [x] No query added to a core page, or: its plan and rows read are above, with the page's rows read and round trips before and after
- [x] A feature query on a core page runs in its own guarded round trip, and a test shows the page still answers 200 when that query throws (none added)

## Checks

- [x] `npm --prefix worker run check` and `npm --prefix worker run test:all` pass
- [x] Each new route has a round-trip assertion and a bad-input test; README **Pages** table updated (no new route; the RPZ Routes table and "Measuring rows read" updated)
- [x] Nothing changed outside `worker/` (except `changelog.yaml`)

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01PV8gH7YWGXueabnnuQ6eSc
