<!-- MR description for Sean's repo, branch claude/rpz-c2-progress-pages → main (6 commits on dd4f3a45, !61's merge).
     Title: "RPZ: front end, part 2 (progress on Program pages, Challenges pages, hand marks)"
     MR C2 of the Dec 10 schedule. Commits: 876f4f53, 15908df2, 412dbafa, d714af2d, 415a86e9, 87f98d4f.
     `check` and `test:all` passed locally on the pushed tree (1,815 pool tests, 168 Node tests, script tests).
     Figures: `npm run measure:rows [-- --rpz]`, Dec 12, unless dated. Written to his MR template
     (.gitlab/merge_request_templates/Default.md): no line deleted. Opened as MR !63 on Dec 12 (Jim's go). -->
## What and why

Part 2 of the RPZ front end: a signed-in rider sees their progress on a Program's page and on new Challenge pages,
and can mark a class done by hand. It also fixes what both !61 reviews left open. Behind `RPZ_SIGNIN`; with the
flag off every page is as before (your parity tests).

Key: **Option B** is the Program page layout Jim chose (card, calendar, pane, lists). **D** is the social MR
(buddies, Graph ⚡), **E** the rider move (Dec 18-20).

## Findings

- **A Program page with the flag on costs a second, guarded trip for everyone:** the zone strips, 275 rows for
  `rpz-25`. The page is `no-store` and can't tell who is signed in (no cookie read), so every view pays it.
- **If that trip fails, the page still answers 200**, without strips.
- **Progress is one more request, for signed-in riders only:** `GET /rpz/api/profile?program=` (267 rows) or
  `?challengePage=` (832 rows), profile and progress in one round trip.
- **Other visitors make no request:** the head loader fetches `rpz.js` only for a browser that has signed in
  (`rpzName` in localStorage) or holds Rides Sync rides.
- **New `/challenges` and `/challenges/:id` pages are cached for everyone** (`page`, 4 h at the edge); progress
  loads in the browser.
- **New nullable column `challenges.site_program`** (migration 0006, no index) links a Program challenge to its
  page. Its values come with E. `/challenges/:id` for such a challenge redirects there (302).
- **Hand marks reuse `POST /manual`** (unchanged).
- **Rides Sync returns the rider to the last page that drew progress.** `/programs` forwards with
  `location.replace`, and that page syncs.
- **The forwarding falls back to `/programs`** when the tab can't keep the rides or the last forward never ran
  the script.
- **Not done from the reviews:**
  - A size cap on decompressed links: a bomb only freezes the tab that opened it.
  - A CSP nonce for the inline loaders: there is no CSP yet.

### From !61's reviews

| Review item | Fix (each with a test) |
|---|---|
| File sync cutoff | a workouts file reaches its newest ride, not now |
| Parts sized in characters | sized in UTF-8 bytes |
| Corrupt compressed link retried | let go as "damaged" |
| 409 retried | let go |
| `setItem` throws | the handoff stays in the address |
| Profile load fails | the error, not Sign in |
| Sign-out has no `.catch` | shows its error |
| Forget calls `renderSettings()` | a kept handoff runs again |
| "every setting" | Delete clears this browser's `rpz*` keys |
| "IPhone", "Dec 20" | "iPhone or iPad"; no date |
| Help: menu on every page | "the Programs list, Bingo and the timer have none" |
| Privacy | `rpz_strava` cookie; Strava called on delete; Stop syncing keeps the id |
| README | kept-rides exception; `immutable` by path; a forged id after a forget; "MR E sets them" |
| `eval` in `rpz-client.test.ts` | `SYNC_MAX_*` in `src/rpz/sync-limits.ts`, imported |
| Loader source-text test | removed |

## What

| File | Change |
|---|---|
| `migrations-rpz/0006_challenges_site_program.sql` | new nullable column |
| `src/rpz/progress-pages.tsx`, `progress-queries.ts` (new) | Program page data, `/challenges` pages, their queries |
| `src/rpz/rider-api.ts`, `riders.ts` | `?program=`, `?challengePage=`; `sitePage` |
| `src/rpz/sync-limits.ts` (new) | `SYNC_MAX_RIDES`, `SYNC_MAX_BODY` |
| `src/pages/programs.tsx`, `src/views/program-page.tsx`, `src/rpz/menu.ts`, `assets.ts` | navbar, loaders, ☰ "Challenges" (flag on) |
| `public/js/rpz.js` | progress, calendar, pane, lists, marks, forwarding; the review fixes |
| `src/rpz/pages.tsx` | Help, What's new, Privacy |
| `scripts/lib/measure-*.ts` | the new routes' scenarios; `EXTRA_TRIPS` for the guarded trips |
| `README.md`, `wrangler.toml` | Pages, routes and cache tables; the flag's pages, migration 0006 |
| tests | `test/rpz-progress-pages.test.ts`, `scripts/test/rpz-progress-script.test.ts` (new); others extended |

## What the tests pin

- **Breaks:** each condition in the new code changed in turn and the tests run: **90 of 90 caught.** The first
  pass on the pages missed 9; each now has a test.
- **Reviewer pass:** `/code-review` found 9 (3 important); all fixed with tests.
- **Security pass by hand:** every inserted string goes through `esc()`; page data goes through `scriptJson`.
  Forwarding goes only to `/program/…` and `/challenges/<id>`.
- **Flag off:** Program pages, `/programs` and the menu unchanged; `/challenges*` 404 with no database trip.
- **Measures:** every scenario is pinned to its route's batches (`measure-rpz.test.ts`, `rpz-progress-pages.test.ts`).

## Failure table (the browser's calls to this worker; no outside service)

| Their answer | Rider sees | Test |
|---|---|---|
| `?program=` / `?challengePage=` 5xx | "Couldn't load your progress" + Try again | progress: "a failed load" |
| the same, no connection | the same | progress: "no connection for the progress" |
| the same, 401 (signed out since) | the space goes; the menu forgets the name | progress: "signed out since" |
| `POST /manual` fails | the server's message; the class stays as it was | progress: "a failed hand mark" |
| zones trip throws (server) | the page without strips, 200 | pages: "zones trip fails" |
| Challenge extras trip throws | the list without strips or graphs, not cached | pages: "without zones and graphs" |

## Cost (worker/AGENTS.md, "The budget")

- **Baseline:** not read (no dashboard access); the figures below are this MR's additions.
- **Worker requests:**
  - +1 per signed-in view of a Program or Challenge page (`/profile?program=` or `?challengePage=`).
  - `rpz.js`: 1 per browser per version (cached a year).
  - At 1,000 riders × 2 such views a day, about 60k a month (0.6% of 10M).
- **CPU:**
  - The Program page's flag-on work is 0.03 ms (36 rides) to 0.07 ms (100 rides), Node 22 warm; script below.
  - Its HTML grows by 2.5 KB (CSS, loader) plus 9 KB of page data for 36 rides.
  - The `/profile` variants reuse `?challenge=`'s profile and progress code.
- **Queries:** one round trip each, except the guarded trips.

  | Request (miss) | main | this MR |
  |---|---:|---:|
  | `/program/rpz-25`, flag on | 1 trip, 331 rows | 2 trips, 606 (+275 zones: index seeks only) |
  | `/rpz/api/profile?program=rpz-29` (36 classes, 300-ride rider) | — | 267 |
  | `/rpz/api/profile?challengePage=PZ60Plus` (150 classes) | — | 832 |
  | `/challenges` | — | 419 (`RPZ_DB`) + the banner |
  | `/challenges/CW-PZ` (250 classes) | — | 502 (`RPZ_DB`) + 3,145 guarded (`DB`) + the banner |

  `/challenges` counts every class of the active library challenges once per cache miss (410 seeded).

  At the request estimate above, about 33M rows a month (60k × (267 + 275)), 0.13% of 25B. Each signed-out view of
  a Program page adds 275.
- **Writes:** None new (hand marks are `POST /manual` as before). Index: none; migration 0006 adds a nullable column.
- **Cache policy:**
  - `/program/:friendlyName`: `no-store`, as on main.
  - `/challenges` and `/challenges/:id`: `page` (edge 4 h); not cached when the extras trip fails; flag off: `not-found`.
  - `/rpz/api/*`: `no-store`.
- **Crons and queues:** None
- **Logs:** None
- **R2:** None
- **New D1 database, R2 bucket or queue:** None
- **New Cloudflare product, second Worker, or Workers Caching:** None
- **New dependencies:** None

CPU script (copy to `scripts/bench-program-page.ts`; esbuild comes with wrangler in `node_modules`):

```ts
import { programPageJson } from "../src/rpz/progress-pages.tsx";
import { zonesById } from "../src/rpz/progress-queries.ts";
const N = Number(process.argv[2] ?? 36);
const rides = Array.from({ length: N }, (_, i) => ({
  ride: { sortOrder: i + 1, externalId: (i + 1).toString(16).padStart(32, "0"), title: `45 min Power Zone Ride ${i}`,
    durationSeconds: 2700, estimatedTss: 50, originalAirTime: "2025-03-04T17:00:00Z", instructorName: "Matt Wilpers",
    miniGraphUrl: `https://i.example/m/${i}.png`, fullGraphPngUrl: `https://i.example/f/${i}.png` },
  scheduledDate: { y: 2027, m: 1, d: 4 + (i % 28) }, weekNumber: 1 + Math.floor(i / 6) }));
const rows = rides.flatMap((r) => [1, 2, 3, 4, 5, 6, 7].map((zone) => ({ external_id: r.ride.externalId, zone, total_seconds_in_zone: 300 })));
const once = () => programPageJson("rpz-25", rides as never, rides[0] as never, new Map(), zonesById(rows));
for (let i = 0; i < 2000; i++) once();
const t0 = performance.now();
for (let i = 0; i < 5000; i++) once();
console.log(`${N} rides: ${((performance.now() - t0) / 5000).toFixed(3)} ms`);
```

Run: `npx esbuild scripts/bench-program-page.ts --bundle --platform=node --format=esm --outfile=/tmp/b.mjs && node /tmp/b.mjs 36`

## Core site

- [x] Query added to `/program/:friendlyName` (flag on): its plan and rows are above. The page goes from 1 round trip
  and 331 rows to 2 and 606.
- [x] It runs in its own guarded round trip; `test/rpz-progress-pages.test.ts` "still answers 200 when the zones
  trip fails".

## Checks

- [x] `npm --prefix worker run check` and `npm --prefix worker run test:all` pass
- [x] Each new route has a round-trip assertion and a bad-input test; README **Pages** table updated
- [x] Nothing changed outside `worker/`

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
