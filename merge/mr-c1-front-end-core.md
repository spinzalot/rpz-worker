<!-- MR description for Sean's repo, branch claude/rpz-c1-front-end-core → main (commit b4ed7bfb on 40a1d971, !60's merge).
     The pushed tree was downloaded and diffed against the tested one: identical.
     Title: "RPZ: front end, part 1 (shared script, Settings, sync in parts, Help, Privacy)"
     MR C1 of the Dec 10 schedule (C split in two, Jim Dec 11). Opened as MR !61 on Dec 11 (Jim's go).
     `check` and `test:all` passed locally on the identical tree (Dec 11, Node 22: 1,774 pool tests, 168 Node tests,
     script tests). Figures: `npm run measure:rows -- --rpz`,
     2026-12-11. Every condition in public/js/rpz.js was broken once by a script (each `if` negated) and the client
     tests run: see "What the tests pin". -->
The sign-in pages become the RPZ front end, part 1: a rider on sourdoughrides.com can sign in, enter their Peloton
username, set up Rides Sync for their device, sync (a workouts file, or a Rides Sync handoff in parts), follow
programs and challenges, and read Help and Privacy. The progress pages (Program page Option B, Challenges, grid,
hand marks) are part 2. Still behind `RPZ_SIGNIN`.

## Findings

- **One static script, cached a year.** `public/js/rpz.js` (plain JS, no build, about 55 KB, 18 KB gzip) is loaded
  as `/js/rpz.js?v=<first 12 hex of its SHA-256>` with `immutable` in `_headers`: one billed request per browser per
  version. A test fails with the right version after an edit. The inline Settings script is gone (only
  `RPZ_CFG` stays inline).
- **`/programs` stays cached and unchanged for everyone else.** With the flag on, `rpzMenu` appends a few lines
  that load the script only when the address has `#pz=` (a Rides Sync handoff). No extra request for other visitors;
  the page is otherwise byte-identical to the flag-off page (tested).
- **New query shape, not a new route:** `GET /profile?progress=0` answers the profile alone (Settings and the
  handoff show no progress): 56 rows instead of 1,358 with `?challenge=CW-PZ`. Any other `progress` value, or
  `progress` with `challenge`, is 400 with no round trip.
- **A crafted link can't tie an account to someone else's Peloton account.** Anyone can link to
  `/programs#pz=…`. Before the first sync that would set `peloton_user_id`, the page asks once: "Sync from Peloton
  account X?" (one tap; "That's not me" drops the rides). A link that names no Peloton account is refused. A link
  can still add rides to the signed-in rider's own history (as in the beta); the server only ever inserts.
- **The handoff's rides stay in the tab until the sync goes through** (`sessionStorage`), so a reload retries after
  a 5xx, 401, 409, 429 or no connection. A refusal (other 4xx), a damaged link or a browser that can't decompress
  lets them go, with a message.
- **Whole history asked less often than the beta.** The beta compared Rides Sync's cutoff with the newest *matched*
  ride, so a rider between programs was asked for a full sync every time. This compares it with the last sync.
  "Never synced" is `lastSync`, not `lastRideAt`.
- **Parts:** at most 500 rides and 100 KB each (the server's own limits, read from `rider-api.ts` by the test), each
  saying `full` and carrying the Peloton id and name; stops at the first error. Classes credited are added up across
  parts; each challenge's count comes from the last part that touched it.
- **Settings to the outline Jim approved (Dec 11):** Syncing (this device's Rides Sync steps first, the others under
  "Another device?", last sync, whole history, workouts file), Classes (follow; per-device switches for retired
  classes, Peloton program rides, 🧠 Tips, ℹ️ Background, 🎉), Account (sign-in, Peloton username, delete). One
  section open at a time; long-press or right-click ↻ opens Syncing. The Classes switches take effect on part 2's pages.
- **Help by task**, the rider's device first, with search over text and hidden keywords. **Privacy rewritten** for
  the RPZ data (rides, Synced from Peloton, saved power, Strava, friends and the Saturday ride, browser-only data,
  who can see what, deleting), dated Dec 11.
- **Left for later:** Rides Sync's addresses (`RIDES_SYNC_SHORTCUT`, `_BOOKMARK`, version 8) are empty until the user
  move; until then Syncing says so and offers the workouts file. Strava's `#rpz=strava-*` outcomes, Buddies, Graphs
  and their Help come with the social MR (D). Progress pages and forwarding to the last viewed page: part 2.
- **When `/me` fails but the profile loads, the rider stays signed in** (the profile decides): the handoff still
  syncs, Account shows the error and "Couldn't load your sign-in methods", and offers no adding. Found by the
  break run: the first version treated it as a sign-out.
- **I rewrote `scripts/test/rpz-settings-script.test.ts`** (yours): it tested the inline script, which moved into
  `rpz.js`. Same five tests, now against the file, plus two (join form; Account opens for a signed-out visitor).

## What

| File | Change |
|---|---|
| `public/js/rpz.js` (new) | the script: Settings, Help, ↻, file sync, the handoff, parts, results |
| `public/_headers` | `/js/rpz.js`: `public, max-age=31536000, immutable` |
| `src/rpz/assets.ts` (new) | `RPZ_JS_VERSION`, `RPZ_JS`, `HANDOFF_LOADER` |
| `src/rpz/menu.ts` | `/programs` gets `HANDOFF_LOADER` (flag on) |
| `src/rpz/pages.tsx`, `pages.assets.ts` | Settings sections, Help topics, Privacy; page CSS |
| `src/rpz/rider-api.ts` | `GET /profile?progress=0` |
| `README.md` | "RPZ pages" (new), Pages and RPZ routes tables |
| `scripts/lib/measure-rpz.ts` | a `?progress=0` scenario (pinned by `test/measure-rpz.test.ts`) |
| tests | `test/rpz-pages.test.ts`, `test/rpz-client.test.ts` (Node config), `scripts/test/rpz-sync-script.test.ts`, `rpz-pages-script.test.ts`, `lib/rpz-stub.ts`; `rpz-rider.test.ts` (+2), `static-assets.test.ts` (+1) |

## What the tests pin

- **Breaks:** every `if` in `rpz.js` (141) negated in turn by a script, client tests run: **141 of 141 caught.** The
  first pass caught 134 of 139; the five it missed were a real bug (below), two untested paths and a stub that
  reused Settings' result box. All fixed, and the changed conditions broken again. The server change: 4 of 4 caught (a fifth, widening `progress === "0"`,
  can't change behaviour: the guard above refuses every other value).
- **Pages** (`test/rpz-pages.test.ts`): the version matches the file; the asset is served `immutable`; Settings'
  sections and `?` links land on existing Help topics; Help's topics, keywords and What's new; Privacy's date and
  sections; `/programs` has the loader once with the flag on and is otherwise identical, cached, 1 DB trip, no RPZ_DB.
- **Sync** (`rpz-sync-script.test.ts`): whole-history ask (never synced, owed, cutoff after the last sync), nothing
  new, the first-sync question (yes, no, not asked again), another Peloton account refused, what a failed sync keeps
  (5xx, 401, 409, 429 vs 400), damaged and compressed links, the version nudge, Max HR, saved power, 1,200 rides in 3
  parts with totals merged, the result shown (hidden challenges left out, notice, 🎉 and reduced motion), a file
  with another name.
- **Pages' script** (`rpz-pages-script.test.ts`): ↻ tap, long touch, drag, right-click; Syncing per device; Classes
  follow and switches; sign-in methods offered; one section open; Help device order, search, address.
- **Profile** (`rpz-rider.test.ts`): `?progress=0` is one trip, the same profile, fewer rows; bad values 400 with 0 trips.

## Failure table (the browser's calls to this worker; no new outside service)

| Their answer | Rider sees | Rides from Peloton | Test |
|---|---|---|---|
| `POST /sync` 400 | the server's message | let go | sync: "refuses them (400)" |
| 401 · 409 · 429 · 5xx | the message + "reload this page to try again" | kept | sync: "keeps the rides … 500, 503, 429, 401" |
| no connection | "No connection…" + reload line | kept | sync: "with no connection" |
| `GET /me` fails, profile loads | the error; still signed in, the handoff syncs | synced | pages: "a failed account check" |
| `GET /profile` 401 | Sign in card (Settings › Account) | kept | settings: signed-out |
| damaged link / no DecompressionStream | "damaged" / "too old … use the file" | let go | sync: "damaged", "compressed" |

## Cost (worker/AGENTS.md, "The budget")

| | main | this MR |
|---|---:|---:|
| `GET /profile?progress=0` (300-ride rider) | — | 56 rows, 1 round trip |
| Settings, Help, Privacy pages | 1 DB trip, cached | the same (tested) |
| `/programs` | cached | the same, + about 200 bytes inline |
| `/js/rpz.js` | — | 1 billed request per browser per version, no CPU |

- Settings now reads `/profile?progress=0` (56 rows) besides `/me`; the handoff the same, then `POST /sync` as before
  (parts: the 2a figures). At 1,000 riders opening Settings twice a day: ≈ 112k rows a day.
- **Crons, queues, logs, R2; new D1 database, R2 bucket or queue; new Cloudflare product; new dependencies:** none.

## Core site

- [x] No query added to a core page (`/programs` gains only the inline loader, flag on)

## Checks

- [x] `npm --prefix worker run check` and `npm --prefix worker run test:all` pass
- [x] Bad input: 400 with no round trip; README "RPZ pages" and the tables updated
- [x] Nothing changed outside `worker/`

🤖 Generated with [Claude Code](https://claude.com/claude-code)
