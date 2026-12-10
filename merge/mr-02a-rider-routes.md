<!-- MR description for Sean's repo, branch claude/rider-routes-2a → main. Title:
     "RPZ rider routes: profile, progress, sync, hand marks, saved power"
     Figures: local D1 with synthetic data through the real app (a throwaway test, same seed as
     scripts/measure-rpz-db.mjs's shapes: 4 challenges, 446 classes, riders with 300 rides, one with 1,000,
     5 saved rides each), 2026-12-07, at 50, 300 and 1,000 riders; CPU from Node (warm) on the ported code.
     Request mix: estimated from the beta's 18 requests per active rider-day (no per-action split recorded).
     Dec 8: the rows-read table is now rerunnable (`npm run measure:rows -- --rpz`); differences from this table are
     explained in merge/mr-02a1-rpz-measure-rows.md. -->
## What and why

The first RPZ rider routes on `RPZ_DB` (merge plan phase 2a), on your cookie session and accounts, one route per
action under `/rpz/api` (`src/rpz/rider-api.ts`; queries in `riders.ts` and `power.ts`; `match.ts` and
`dates.ts` ported from RPZ Challenges, the same behaviour on random input: see the port check in the thread):

- `GET /profile?challenge=ID`: the rider's profile (Peloton username, visibility, saved rides, the challenge
  picker, classes added since the last sync) with that challenge's progress; `rider: null` until the account joins
- `GET /progress/:id`, `POST /join`, `POST /settings`, `POST /challenge-view`
- `POST /sync`: matches the rider's trimmed Peloton CSV to classes and stores new rides. It takes at most 500
  rides a request, so a full history comes in parts (`part: { index, count }`), and only the last part records
  the sync. A request in parts is a full sync unless it says `full: false`; a single request is ordinary unless
  it says `full: true`. Size never decides. A rider's ordinary first sync leaves every active challenge owing a
  full one
- `POST /manual`: a hand mark on or off (explicit `on`, so a retry is harmless)
- `POST /power-save`, `POST /power`, `GET /power/:workoutId`: saved power (opt-in, last 5 rides)
- `GET /power-on?u=`: the Rides Sync bookmark asks from members.onepeloton.com whether to read power (CORS to
  that origin only, no session, answers only `{ on, fresh? }`)

All behind `RPZ_SIGNIN`, `no-store`, same-origin POSTs, 401 without the session cookie and 400 for bad input,
both before any D1 work. Answers are plain JSON with `{ "error" }` and a status, like your sign-in routes.

Your review changes on !53 are followed. First, `classes.added_on` and `riders.last_sync_on` are compared as
full ISO timestamps; a test adds a class later on the day of a sync. Second, usernames rely on the column's
NOCASE and are not unique. `/join` allows a name another account holds and answers `sharedName` (how many
accounts, and how they sign in), so the page can suggest signing in with that method and linking instead.
`/power-on` is on when any holder has saving on. `POST /power` saves only for the signed-in account, and only
with its own switch on.

Not in this MR: buddies and the `buddies_snapshot` updates (MR 2b hooks them into sync, hand marks, join,
settings and account delete), friends, the group ride, Strava, admin, UI, data move.

Small changes to your files: `api.ts` exports `answer`, `fail`, `sessionOf`, `signedOut` and `body` (now with an
optional size cap, default unchanged) and mounts the rider routes; `accounts.ts` exports `sessionAccount` and
now holds `SignedOutError` (moved from `api.ts`, so both use one class); `db/batch.ts` exports `BatchResults`;
`cache-purge.test.ts` lists the seven new POSTs as purging nothing (they write only `RPZ_DB`).

A question for you: `sharedName` names how another account with the same username signs in (Discord or Google),
as the beta's refusal did. Fine, or should it say only "another account uses this name"?

## Cost (worker/AGENTS.md, "The budget")

- **Baseline:** the RPZ Challenges beta: 17 riders, about 10 active a day, 18 requests per active rider-day.
  sourdoughrides.com's own usage: the author has no access to its Cloudflare dashboard, so, per AGENTS.md, the
  owner adds it: requests, CPU-ms, D1 rows read and rows written a month, staging and production together.
- **Worker requests:** these routes replace about 11 of the beta's 18 requests per active rider-day (estimated:
  profile 3, progress 3, sync 1, hand marks 1.6, `/power-on` 1, saved-ride graph 1, saving 0.3, settings and the
  rest 0.1). That is 3.3k a month for today's riders, 58k at 300 riders (176 active a day) and 194k at 1,000 (588
  active), 1.9% of 10M. A full sync adds one request per 500 rides of history. It happens once for each new
  rider, and again when classes are added to a challenge whose older classes the rider hasn't covered. Beta
  riders' rides carry over, so they need no re-sync.
- **CPU:** the JavaScript per request, measured in Node on the ported code (warm): progress 0.24 ms for a 250-class
  challenge with its JSON (0.05 ms for a 36-class program), profile under 0.01 ms, saving 5 rides' power 0.2 ms
  (about 5 ms for the most the 1 MB cap lets through: 10 rides at 1-second readings). Parse and match, re-measured
  2026-12-07 on Node 22 after the review fixes: 0.3 ms for an ordinary 30-ride sync and 1 ms for a 500-ride part
  when the file's times carry numeric offsets (`(-05)`); 0.5 ms and 6 ms when they carry zone names (`(CDT)`).
  With routing, the session hash and D1 bindings, a request costs about 0.5–1 ms, and a sync part at most about
  7 ms. A full history in one request would be about 20 ms at 10k rides with numeric offsets and about 120 ms
  with zone names (scaled from the 500-ride figures), hence the 500-ride limit (`SYNC_MAX_RIDES`, checked by
  counting lines before parsing; body capped at 128 KB). Monthly at 1,000 riders: about 0.15M CPU-ms (0.5% of
  30M), an estimate from the per-request figures. Not yet measured on Workers; staging's CPU time per invocation
  will confirm it.
- **Queries:** every statement finds the rider through the session in the same batch (`sessionAccount`, a
  primary-key seek) and is a primary-key or index seek; only `challenges` (a handful of rows), `type_rules` (about
  15) and the request's own JSON list are scanned. `test/rpz-rider.test.ts` checks every statement's plan for any
  other scan and pins rows read on its fixture. Round trips: 1 per route. `/sync` takes 2 (read what matching
  needs, then one transaction that writes and reads the report and profile). `/profile` takes 2 when it has no
  `?challenge=` or that challenge is no longer shown. Bad input or a missing cookie takes 0. Rows read
  (`meta.rows_read` summed over the batches, local D1 with synthetic data, measured once on 2026-12-07 with a
  test that is not committed; RPZ scenarios for `npm run measure:rows` follow in a small MR before 2b, so these can
  be rerun), **the same at 50, 300 and 1,000 riders**:

  | Route | Rows read | Plan |
  |---|---|---|
  | `GET /profile?challenge=` | 54 + progress (1,365 with a 250-class challenge, 261 with a 36-class program) | PK seeks on sessions, accounts, riders; `completions` PK prefix (max); `classes_by_week` per program; `power_traces_by_time`; `classes_by_added` per challenge |
  | `GET /progress/:id` | 210 (36 classes), 1,314 (250 classes) | `classes` PK range; `completions_by_key` (class_key, account_id) seek per class; `manual_by_challenge` |
  | `POST /sync`, ordinary (30 rides) | 124 with nothing new; plus the progress of each challenge a new ride counts in (1,426 for a 250-class one) | `completions` PK range from the file's first ride; `classes_by_air` per span; then the progress reads |
  | `POST /sync`, 500 rides (a part of a full sync) | 547 with no new ride, 1,864 with 100 | every active class (`classes` PK per active challenge, 446 rows) |
  | `POST /join`, `/settings`, `/challenge-view`, `/power-save` | 64, 57, 66, 56 (the write, then the profile) | PK seeks; `riders_by_username` for the join hint |
  | `POST /manual` | 7 on, 6 off | PK seeks |
  | `POST /power` | 27 (1 ride), 47 (5) | PK seeks; `power_traces_by_time` for the keep-5 trim |
  | `GET /power/:workoutId` | 5 | PK seek |
  | `GET /power-on` | 1 + 1 per account holding the username | `riders_by_username`, then `power_traces` PK prefix |

  Per active rider-day with the mix above: about 5.7k rows read (most of it progress of 250-class challenges).
  1.7M a month for today's riders, 30M at 300 (0.12% of 25B), 100M at 1,000 (0.4%). A full sync reads about
  1.9k rows per 500-ride part (about 38k for a 10k-ride history, once).
- **Writes:** `completions` (one row per new matched ride, a few a week per rider, plus its `completions_by_key`
  entry), `riders` (1 per sync's last part, settings, join, picker, saving switch), `manual` (1 per mark),
  `power_traces` (up to 5 per save, the trim deleting the oldest). Per active rider-day about 14 rows with index
  entries; 4k a month today, 74k at 300 riders, 247k at 1,000 (0.5% of 50M). Local D1 counted 1 for a settings
  write, 2 for a hand mark, 20 for saving 5 rides and 100 for a sync part storing 100 rides (it counts no index
  entries here). No new indexes.
- **Cache policy:** `no-store` for every route (`/rpz*` is never cached; the default-deny middleware and
  `answer` both set it). `/power-on` adds `Access-Control-Allow-Origin: https://members.onepeloton.com` and
  `Vary: Origin`, and sends no cookie.
- **Crons and queues:** None.
- **Logs:** None on the request path. Errors go to your global handler as before.
- **R2:** None.
- **New D1 database, R2 bucket or queue:** None.
- **New Cloudflare product, second Worker, or Workers Caching:** None.
- **New dependencies** and their bundle size: None. The new modules are 64 KB of TypeScript source, most of it comments.

## Core site

- [x] No query added to a core page, or: its plan and rows read are above, with the page's rows read and round trips before and after
- [x] A feature query on a core page runs in its own guarded round trip, and a test shows the page still answers 200 when that query throws (none added)

## Checks

- [x] `npm --prefix worker run check` and `npm --prefix worker run test:all` pass
- [x] Each new route has a round-trip assertion and a bad-input test; README **Pages** table updated
- [x] Nothing changed outside `worker/` (except `changelog.yaml`)


🤖 Generated with [Claude Code](https://claude.com/claude-code)
