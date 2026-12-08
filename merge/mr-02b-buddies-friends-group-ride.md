<!-- MR description for Sean's repo, branch claude/rider-routes-2b-main → main (commit d89aaaf6, one commit on 2d6cf035, !55's merge).
     Title: "RPZ phase 2b: buddies, friends and the Saturday group ride"
     Not opened yet (Jim opens it when he says so). The first build (claude/rider-routes-2b, a863ed71) sat on !55's
     pre-review head; this is the same change moved onto main, with Sean's a1acd21e adopted.
     `check` and `test:all` passed locally on the identical tree (Dec 8, Node 22: 1,683 pool tests, 163 Node tests,
     script tests); no Workers Builds status has
     reached GitLab since Dec 3. Figures: `npm run measure:rows -- --rpz --riders 50,300,1000`, 2026-12-08, Node 22,
     wrangler 4.124. Every "a test pins X" line below was checked by breaking X and watching that test fail. -->
**Please confirm this first:** this replaces your Dec 6 plan (rebuild a challenge's whole buddies row on every
write) with rewriting only the writer's entry, for the cost reasons in the first finding. If you'd rather keep the
rebuild, say so before reviewing the rest; most of the code depends on it.

## Findings

- **Entry update, not whole-row rebuild.** Each write rewrites only the writer's entry in `buddies_snapshot`:
  about 3,300 rows read. A whole-row rebuild of a 250-class challenge reads 803k rows at 1,000 riders, not the 177k
  !53 estimated from draft SQL. Rebuilding on every write would be up to about 37B rows a month, more than the
  25B allowance; entries are about 150M (0.6%).
- **The buddies view's CPU grows with the row.** Parse, filter and send: about 0.8 ms at 210 sharing riders
  (143 KB row) and 2.5 to 3 ms at 700 (405 KB), near the 3 ms average ceiling (the beta has 17 riders). **We revisit at 400 riders sharing one challenge:**
  store done classes as bit sets instead of index lists (a smaller row to parse), or cache the view.
  Method below.
- **Row size.** About 550 bytes per sharing rider plus the class list: 402 KB at 700 riders on a 250-class
  challenge. It passes 1 MB at about 1,800 and D1's 2 MB row limit at about 3,600. Each entry write rewrites the
  whole row in storage (billed as one row written).
- **A migration that adds, retires or changes a challenge's classes must delete that challenge's row**
  (`DELETE FROM buddies_snapshot WHERE challenge_id = …`). README says so. If one forgets, the next write finds
  the row stale and empties it, and the next view rebuilds it.
- **Two behaviours differ from the beta** (Jim's choices):
  - RSVP names follow visibility, per the `riders.visibility` comment in !53. Others are counted, not named.
  - Friend search matches the start of a username (an index range), not `LIKE '%q%'` (AGENTS.md rule 6).
- **Usernames aren't unique** (!53): adding a friend by name lists every account using it, and the list shows
  the name once with `accounts: n`.

## What

Phase 2b of the RPZ merge, on 2a's session and rules (401 / 400 with no round trip / 409 before joining, plain
JSON errors, one round trip each):

| Route | Does |
|---|---|
| `GET /rpz/api/buddies/:id` | the challenge's classes, and each other rider the viewer may see with the classes they have done |
| `GET /rpz/api/friends` | the rider's list: each username once, whether it shares with the rider, how many accounts use it |
| `GET /rpz/api/friends/search?q=` | names starting with `q` among riders sharing with everyone, plus exactly `q` among all (≤ 20) |
| `POST /rpz/api/friends` | `{ username, on }`: list or unlist every account using that name; answers the list |
| `GET /rpz/api/group-ride?key=sat` | the next Saturday ride: the program class for its day, and the RSVPs |
| `POST /rpz/api/group-ride` | `{ eventId, status }`: in, maybe, out, or `""` to take it back; 409 for a ride no longer shown |

**The snapshot** (`src/rpz/buddies.ts`; shape at the top of the file):
- One row per challenge: its classes (not retired, not type Other, `seq` order) and, per rider sharing with
  Everyone or Friends, username, Discord name, visibility and done classes (indexes into the class list).
- Done means what it means on the progress page: a ride of the class's key in the count window (twins take one
  ride each), or a hand mark.
- The entry is computed inside D1 in the statement that writes it (`json_set` / `json_remove`): nothing read
  first, so two writers can't lose each other's change.
- Hooks, each in its route's existing batch: `/sync` (each challenge its new rides count in, on every part),
  `/manual`, `/join` and `/settings` (name and visibility; Nobody removes the entry), `/delete` (the entry goes
  before the account: no foreign key, as your !53 review said).
- Stale row (classes or dates changed): a sync rebuilds it in the same statement; a hand mark, join or settings
  empties it (they don't know the count window); the view rebuilds a missing or emptied row in a second trip.

**The view** sends every other rider the viewer may see (Everyone; Friends: only riders who list the viewer) with
their done list. The page drops the viewer's own done classes, since it has their progress (Jim's choice; doing
it on the server costs about 800 more rows a view).

**Other changes:** `syncSpans` (a1acd21e) is used unchanged. New scenarios in `RPZ_SCENARIOS` name the rider they
run as. `src/rpz/rider-api.ts` registers the routes; `riders.ts` adds the sync, join, settings and hand-mark hooks;
`accounts.ts` and `api.ts` the `/delete` one; `scripts/measure-rows.ts` prints each row's size. No migration.

## What the tests pin

Each was checked by breaking the thing and running the test:
- **Plans** (`test/rpz-buddies.test.ts`, "every statement seeks by primary key or index"): no scan but the small
  tables (`challenges`, `buddies_snapshot`), one challenge's classes already read by primary key, and co-routine
  subqueries; the sync's rebuild branch alone scans `riders`. The entry reads
  `SEARCH m USING COVERING INDEX completions_by_key (class_key=? AND account_id=?)` and
  `SEARCH h USING PRIMARY KEY (…)` per class; search reads `riders_by_username` as a range.
  Broken by: `+m.class_key` in the entry.
- **Entry = rebuild**: after a hand mark, settings and a sync, every entry equals a fresh whole-row rebuild.
  Broken by: dropping hand marks from the entry (4 tests fail).
- **Stale row**: a class added without deleting the row → the next hand mark empties it, the next view rebuilds
  it. Broken by: making the class-list comparison always true.
- **Delete** removes the rider's entry from every row and leaves others. Broken by: dropping it from `/delete`.
- **Visibility**: a Friends-only rider shows only to riders it lists, in the view and in RSVP names. Broken by:
  dropping each check.
- **Round trips and bad input**: each new route asserts its trip count. Bad input answers 400 (search: `[]`);
  the buddies view, search and both POSTs also assert 0 trips for it. Broken by: dropping search's `USERNAME_RE`
  check.
- **Scenarios match the routes** (`test/measure-rpz.test.ts`): each sends RPZ_DB exactly the route's round trips
  (SQL and parameters) for its request, and every route has one. Broken by: a scenario that never rebuilds,
  another search text, a route left without a scenario.
- **Cache policy** (`test/cache-purge.test.ts`): both new POSTs listed as "writes RPZ_DB, which no cached page
  reads". Broken by: removing one.

## Cost (worker/AGENTS.md, "The budget")

Rows read per request from `npm run measure:rows -- --rpz --riders 50,300,1000`; the same at every rider count
unless three figures are given (50 / 300 / 1,000). Each scenario's name in the report says which rider it runs as.

| Route (scenario's rider) | Before (2a) | Now | Notes |
|---|---:|---:|---|
| `GET /buddies/CW-PZ`, 250 classes (300 rides) | — | 15 / 20 / 16 | the row, the challenge, the viewer's friends rows |
| the same, row missing: rebuilt | — | 44k / 244k / 803k | once per challenge after a class migration, or on first view |
| `POST /manual` on / off (1,000 rides) | 7 / 6 | 3,551 / 3,550 | + the entry (3,544) |
| `POST /sync` ordinary, 3 new in CW-PZ (300 rides) | 1,534 | 4,475 | + the entry (2,941) |
| `POST /sync` part with 100 new / last part (1,000 rides) | 3,409 / 2,864 | 7,071 / 6,526 | + the entry |
| `POST /sync` ordinary, CW-PZ row stale (300 rides) | — | 46k / 246k / 805k | the sync rebuilds it |
| `POST /settings` (1,000 rides) | 57 | 969 | + name and visibility in 4 rows (each row's class list compared) |
| `POST /settings` Nobody → Everyone (rider 1) | — | 5,283 | an entry made in each of the 4 challenges |
| `POST /join` first / again / name taken | 51 / 61 / 50 | 958 / 973 / 957 | + the same check of 4 rows (a new rider shares with nobody: no entry) |
| `GET /friends` (1,000 rides) | — | 16 / 15 / 15 | 5 friends |
| `GET /friends/search?q=PelotonRider_1` | — | 21 / 43 / 43 | the widest prefix in the seed (111 names at 1,000) |
| `POST /friends` add / remove | — | 26 / 27 (27 / 28 at 50) | |
| `GET /group-ride` | — | 170 / 396 / 1,027 | about 125 + 3 per reply; a third of riders reply in the seed |
| `POST /group-ride` | — | the card + 4 | |

- **Baseline:** we can't see your dashboard. At under 1% of each allowance this fits unless today's usage is
  already near half. Can you add today's figures?
- **Month at 1,000 riders.** Today's usage is the beta's 17 riders on Jim's account, not yours. At the beta's
  rate: 588 riders active a day, 2.6 snapshot writes each (syncs, hand marks), and a guess of 3 buddies views,
  2 group-ride cards and 1 friends call each.
  - Rows read: entries 588 × 2.6 × 30 × 3,300 ≈ 150M; views ≈ 1M; group ride ≈ 8M (30 replies a ride);
    rebuilds 803k per challenge per class migration. About 160M, **0.6% of 25B**.
  - Rows written: about 46k entry writes plus RSVPs and friends, under 0.1% of 50M.
  - Requests: about 106k (views, cards, friends), 1% of 10M.
  - CPU: views 53k × about 2.5 ms ≈ 130k CPU-ms (0.4% of 30M) at 700 sharing riders; other routes little.
    Entries and rebuilds run inside D1.
- **Storage:** the rows above; README "Size and retention" updated (it said 375 bytes per rider, with no class
  list or names).
- **Writes on read paths:** the view rebuilds a missing or stale row. Once per challenge per class migration.
- **Cache policy:** `no-store`, like every `/rpz` path.
- **Crons and queues:** None.
- **Logs:** None.
- **R2:** None.
- **New D1 database, R2 bucket or queue:** None (2a's tables; no migration).
- **New Cloudflare product, second Worker, or Workers Caching:** None.
- **New dependencies** and their bundle size: None. `src/rpz/buddies.ts` is about 26 KB of source, mostly
  comments and SQL.

<details><summary>How the view's CPU was measured</summary>

Node 22, warm (50 runs, then the mean of 200), on a synthetic row of the seed's size: 250 classes, N riders
with 125 done classes each, a fifth Friends-only. It times `usableSnapshot` + `buddiesBody` + `JSON.stringify`,
what the route does after its round trip. Run from `worker/` with
`node --experimental-strip-types bench.ts 700 125`:

```ts
import { buddiesBody, usableSnapshot } from "./src/rpz/buddies.ts";
const N = Number(process.argv[2] ?? 700), C = 250, X = Number(process.argv[3] ?? 125);
const c = Array.from({ length: C }, (_, i) => [String(i).padStart(32, "a"), `45 min Power Zone Ride ${i}`, "Charlotte Weidenbach", 45, "PZ", 1700000000 + i, null, null, null]);
const r: Record<string, unknown> = {};
for (let i = 0; i < N; i++) r[crypto.randomUUID()] = { u: `PelotonRider_${i}`, d: `discord_${i}`, v: i % 5 === 4 ? "Friends" : "Everyone", x: Array.from({ length: X }, (_, k) => (k * 3 + i) % C).sort((a, b) => a - b) };
const data = JSON.stringify({ v: 1, d: [null, null], w: [0, 0], c, r });
const ch = { id: "CW-PZ", name: "x", kind: "Library", count_from: null, count_to: null };
let out = "";
const run = () => { out = JSON.stringify(buddiesBody("me", "Everyone", ch, usableSnapshot([{ data }], ch)!, [], [])); };
for (let i = 0; i < 50; i++) run();
const t = performance.now(); for (let i = 0; i < 200; i++) run();
console.log(`row ${(data.length / 1024).toFixed(0)} KB, answer ${(out.length / 1024).toFixed(0)} KB, ${((performance.now() - t) / 200).toFixed(2)} ms`);
```

Two runs at 700 riders: 3.00 and 2.50 ms (405 KB row, 335 KB answer); at 210: 0.81 ms (143 KB). Workers' CPU
differs from Node's; treat these as the order of magnitude.
</details>

## Core site

- [x] No query added to a core page, or: its plan and rows read are above, with the page's rows read and round trips before and after
- [x] A feature query on a core page runs in its own guarded round trip, and a test shows the page still answers 200 when that query throws (none added)

## Checks

- [x] `npm --prefix worker run check` and `npm --prefix worker run test:all` pass
- [x] Each new route has a round-trip assertion and a bad-input test; README **Pages** table updated
  (`/buddies/:id`'s second trip), and README "RPZ rider data" (Routes, Buddies, Friends, Group ride, Size)
- [x] Nothing changed outside `worker/`

🤖 Generated with [Claude Code](https://claude.com/claude-code)
