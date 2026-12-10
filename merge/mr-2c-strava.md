<!-- MR description for Sean's repo, branch claude/rpz-strava → main (commits 4c100b3b + 1938ddcc on 37c53812, !59's
     merge; 1938ddcc changes comments and README only: Strava's limit is 999). Title: "RPZ: Strava for Graph ⚡ (connect, sealed tokens, power, recent rides, traces)"
     MR B of the Dec 10 schedule. Opened as MR !60 on Dec 11 (Jim's go).
     `check` and `test:all` passed locally on the identical tree (Dec 11, Node 22: 1,756 pool tests, 163 Node tests,
     script tests); the pushed tree was downloaded and diffed against it (identical). No Workers Builds status has
     reached GitLab since Dec 3. Figures: `npm run measure:rows -- --rpz --riders 50,300,1000`, 2026-12-11, on this
     branch and on main. Every "Broken by" below was done and a test failed (27 breaks, all caught; two first passed
     and their tests were fixed, see Findings). -->
The Strava overlay from the RPZ Challenges beta, on your worker: a rider connects their own Strava, and Graph ⚡ can
draw a ride they posted there over the class graph. Tokens are sealed as your !53 review asked. No page reads these
routes yet (phase 3).

## Findings

- **Tokens sealed** (your !53 review): AES-GCM, 256-bit key from a new secret `STRAVA_TOKEN_KEY`, a random 12-byte IV
  on every write (connect and refresh), and the account id and column as associated data. A sealed token copied
  into another row or column doesn't open. Stored as `v1.<iv>.<ciphertext>` in the existing columns: no migration.
  Never logged or returned; the profile gets `strava: { connected, name, ftp }` only.
- **No key rotation.** Changing `STRAVA_TOKEN_KEY` leaves every link unusable until its rider connects again. The
  `v1.` prefix leaves room for a second key later.
- **Connect is now a server round trip** (`/strava/start` → Strava → `/strava/callback`), like Discord sign-in: a
  state cookie, so a link someone else started can't be completed in your browser. The beta's page posted the code
  itself, with no state check.
- **The cap is 999** (`STRAVA_MAX_ATHLETES`): Strava raised Jim's app to 999 athletes. It is checked before the
  rider goes to Strava, and held in the write (an insert guarded by the count), because the code is traded between
  the two. A token for a link the write refuses is revoked at once. If Strava refuses anyway, the trade's error (a
  403, or one naming the limit) also comes back as `strava-full`; that answer's shape is assumed, not seen live.
- **No number reaches riders.** The routes send only the `strava-full` outcome; the page (phase 3) words it without
  a limit. Jim watches the count (`select count(*) from strava_links`) and asks Strava for more at 900, then
  `STRAVA_MAX_ATHLETES` goes up with it. The comment in the applied `0004_riders.sql` still says 10; I left the
  migration as merged.
- **Delete revokes Strava's access too** (Jim's choice): `/delete` removes the link in its one batch (`RETURNING`
  the sealed tokens), then calls Strava's deauthorize. Best effort: a failure or a token that won't open still
  deletes. Disconnect does the same, and now **refreshes an expired access token before revoking**. Strava refuses
  an expired one, so the beta's revoke would fail silently once the token was 6 hours old.
- **A refresh can't overwrite a newer pair:** the update matches the refresh token it replaced. Two requests
  refreshing at once used to race (the beta wrote whichever finished last).
- **The callback domain stays the beta's until Dec 20.** Jim's Strava app allows one domain. `STRAVA_CLIENT_ID` is
  empty in staging and production until then, so the Strava routes answer 503; at the move, set it to 298650
  together with the domain.
- **Cost:** every route that answers with the profile reads 2 rows more (the Strava status seek). The Strava routes
  read 5 to 58 rows. A traces answer costs 0.7 ms of CPU for a 45-minute ride, 2.7 ms for 4 hours (the cap): near
  your 3 ms, as in the beta.
- **Two of my tests passed after their rule was broken, and are fixed.** The 30-minute match test stayed 404 without
  the window, because the fake had no streams. The "profile carries no tokens" check needed the token both selected
  and sent to fail.
- **Secrets to set per environment (yours):** `STRAVA_CLIENT_SECRET` (Jim's, from his Strava app) and
  `STRAVA_TOKEN_KEY` (`openssl rand -base64 32`). The data move (MR E) seals the beta's plaintext tokens with
  `sealToken`.

## What

New `src/rpz/strava.ts` (Strava client, sealing, queries) and `src/rpz/strava-api.ts` (routes, registered with the
rider routes: same flag, same-origin POSTs, `no-store`, the cookie session):

| Route | Was (beta) | Does |
|---|---|---|
| `GET /rpz/api/strava/start?mobile=1` | the page's redirect | state cookie (10 min, path `/rpz/api/strava`), 302 to Strava; back to `/settings#rpz=strava-…` when signed out, not joined or at the cap |
| `GET /rpz/api/strava/callback` | `stravaConnect` | checks state, scope (activity access) and code, trades it, stores the link; 302 to `/settings#rpz=strava-<outcome>` |
| `POST /rpz/api/strava/disconnect` | `stravaDisconnect` | removes the link, revokes; `{ profile }` |
| `GET /rpz/api/strava/power?rodeAt=&len=` | `power` | the activity that started within 30 min of the ride; traces one value a second |
| `GET /rpz/api/strava/recent?page=` | `recentRides` (Strava part) | 10 activities a page, each with the synced class ridden within 10 min |
| `GET /rpz/api/strava/activity/:id?len=` | `rideTraces` (Strava part) | one of the rider's own activities' traces |

- Outcomes: `connected`, `cancelled`, `expired`, `failed`, `full`, `scope`, `signed-out`, `join-first`.
- Strava's answers: 401 → 409 "Connect Strava again", 429 → 429, 404 → 404, others and a 10 s timeout → 502.
  Not set up (no client id, secret, or a 32-byte key) → 503 with no round trip.
- `POST /rpz/api/delete` gains the link's removal and the revoke (still one round trip).
- `wrangler.toml`: `STRAVA_CLIENT_ID = ""` and `STRAVA_MAX_ATHLETES = "999"` in each `[vars]`, with the secrets
  described in the comment.
- README "RPZ rider data": a Strava part, the routes in the table, updated figures.
- `measure-rpz.ts`: seeded links are sealed (`RPZ_STRAVA_ENV`, a key of the seed's own). A scenario can name its
  status, cookie and a fake `fetchRpz`. The pool test compares sealed parameters by shape (random IV).
  `scripts/bench-strava-traces.ts` measures the traces CPU.

## What the tests pin

Each was checked by breaking it and seeing a test fail (`test/rpz-strava.test.ts` unless named):
- **Sealed at rest:** no plaintext token in `strava_links`; a fresh IV per seal; opens only for the same account,
  column and key; a tampered value doesn't open. Broken by: storing the token as is; a fixed IV; a constant
  associated data.
- **Never out:** no token in any response body or header, or any console line, across the whole file; the profile's
  `strava` has no token. Broken by: logging the refreshed token; selecting and sending `access` in the profile.
- **Set-up:** a key that isn't 32 bytes, or a missing secret or id → 503, no round trip. Broken by: accepting any
  key length.
- **Connect:** wrong or missing state, a cancel, a bad code, missing activity scope → back with no D1 and no Strava
  call; a not-joined rider is sent back before the code is traded; reconnect keeps `connected_on`. Broken by: each
  check; updating `connected_on`.
- **Cap:** at the cap a new rider is sent back and a connected one reconnects; a link made while the rider is on
  Strava wins and the new token is revoked; Strava's 403 → `full`. Broken by: dropping the start check; the
  write's count; the revoke; the 403 mapping.
- **Refresh:** an expired token is refreshed once and the new pair stored under a new IV; an older refresh doesn't
  overwrite a newer pair. Broken by: never refreshing; dropping the old-token match.
- **Revoke:** disconnect (one round trip) and delete (still one) call deauthorize with the access token, refreshing
  an expired one first; Strava down still disconnects. Broken by: dropping each call; skipping the refresh.
- **Graphs:** the closest activity within 30 minutes, the one-a-second grid with gaps filled, `len` stretching it;
  recent rides matched to the synced class (second round trip only with activities); another athlete's activity →
  404. Broken by: dropping the window; the athlete check.
- **Input:** bad `rodeAt`, `len`, `page`, `id` → 400 with no round trip and no Strava call. Broken by: widening
  `len`.
- **Every rider route** (`test/rpz-rider.test.ts`): the Strava API routes answer 404 with the flag off, 401 without a
  session, 403 cross-origin, with no round trip. Broken by: a route without the session wrapper.
- **Cost pinned** (`test/rpz-rider.test.ts`): profile, settings, sync each +1 row on the fixture. Broken by: an
  extra profile statement.
- **Plans:** every Strava statement seeks by key; only the cap's count scans `strava_links`. Broken by: dropping the
  account filter from the recent-classes read.
- **Scenarios match the routes** (`test/measure-rpz.test.ts`), and every route is covered. Broken by: an extra
  statement in the routes' Strava read.

## Cost (worker/AGENTS.md, "The budget")

`npm run measure:rows -- --rpz --riders 50,300,1000`, on main (37c53812) and on this branch; the same at every
rider count.

| Route (scenario's rider) | main | this MR | Why |
|---|---:|---:|---|
| `GET /profile?challenge=CW-PZ` (300 rides, has Strava) | 1,356 | 1,358 | the Strava status seek |
| every other route answering with the profile (join, settings, challenge view, power switch, syncs) | n | n + 2 | the same seek (e.g. settings 985 → 987, ordinary sync 240 → 242) |
| `GET /strava/start` | — | 15 | who, status, and the count of links (10 seeded; at most the cap) |
| `GET /strava/callback`, new link | — | 29 | the start's reads; the guarded upsert (counts again) and who |
| `POST /strava/disconnect` | — | 58 | the delete, then the profile |
| `GET /strava/power` | — | 5 (6 on a refresh) | who and the link; the refreshed pair |
| `GET /strava/recent` (10 activities) | — | 37 | who and the link; the rider's rides between the activities, with their classes |
| `GET /strava/activity/:id` | — | 5 | who and the link |

- **Month at 1,000 riders** (588 active a day): +2 rows on, say, 5 profile-carrying requests per active rider a day
  ≈ 180k rows read; Strava graphs at 200 a day ≈ 30k. Under 0.001% of 25B. Rows written: 1 per connect,
  disconnect or refresh (a refresh every 6 hours of use).
- **Requests:** the same routes the beta served, now on your worker. Each Strava route makes 1 to 3 subrequests to
  Strava. Strava's per-app request rate limits are shared by every rider.
- **CPU:** 0.7 ms (45 min) to 2.7 ms (4 h) for a traces answer, Node 22 warm:
  `node --experimental-strip-types scripts/bench-strava-traces.ts [minutes]`. AES-GCM on a 40-byte token: µs.
- **Storage:** one row per connected rider (~300 bytes). **Cache policy:** `no-store`, like every `/rpz` path.
- **Crons, queues, logs, R2; new D1 database, R2 bucket or queue; new Cloudflare product; new dependencies:**
  None (Web Crypto is built in).

## Core site

- [x] No query added to a core page
- [x] A feature query on a core page runs in its own guarded round trip (none added)

## Checks

- [x] `npm --prefix worker run check` and `npm --prefix worker run test:all` pass
- [x] Bad input: 400 with no round trip; not set up: 503 with none; README "RPZ rider data" updated
- [x] Nothing changed outside `worker/`

🤖 Generated with [Claude Code](https://claude.com/claude-code)
