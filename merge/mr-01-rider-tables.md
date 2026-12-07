<!-- MR description for Sean's repo, branch claude/rider-tables-rpz-migrations-tsahog → main.
     Figures: scripts/measure-rpz-db.mjs (this repo) on local D1, synthetic riders, 2026-12-06; beta usage from
     RPZ Challenges' Settings › Admin › Usage, Dec 2–6 (47 rider-days). -->

## What and why

RPZ rider tables in `RPZ_DB` (merge plan phase 1): `migrations-rpz/0002_challenges.sql` (`challenges`,
`classes`, `type_rules`, `buddies_snapshot`) and `0003_riders.sql` (`riders` profile, `completions`, `manual`,
`friends`, `group_rsvps`, `strava_links`, `power_traces`), keyed by `accounts.account_id` with `ON DELETE
CASCADE`, plus the regenerated `src/db/rpz-schema.ts` and a README section ("RPZ rider data"). Schema only: no
routes, no handlers, no data. Follows the Dec 6 decisions: the profile is its own table (not columns on
`accounts`), lists start as RPZ_DB tables, saved power stays in D1, buddies become one snapshot row per
challenge. No email, feedback, admin or usage tables. Our `riders.buddy_opt_in` folds into `visibility` and
`status` is dropped (account delete and your roles replace it).

## Cost (worker/AGENTS.md, "The budget")

- **Baseline:** the RPZ Challenges beta today: 17 riders, about 10 active a day, 179 requests and 154k rows
  read a day on its own D1 (15.5k rows per active rider-day). sourdoughrides.com's own usage: please fill in.
- **Worker requests:** None in this MR. When the routes land, at today's rate (18 requests per active rider-day,
  less the `image` proxy that goes away): about 7k a month for today's riders, 125k at 300 riders, 417k at
  1,000 (4% of 10M).
- **CPU:** None in this MR.
- **Queries:** None run in this MR. Draft SQL for each later route against these tables, measured on local
  D1 (`meta.rows_read` summed per batch, the session seek included), the same at 17, 300 and 1,000 riders
  unless shown:

  | Route (later MR) | Rows read | Plan |
  |---|---|---|
  | profile (`/me`, `boot`) | 46 | primary-key and index seeks; `challenges` and `type_rules` scanned (≤ 15 rows) |
  | progress, 36-class program / 250-class challenge | 196 / 1,305 | `classes` PK range, `completions_by_key` seek per class |
  | buddies view (snapshot + my rows) | 137–818 | snapshot PK, my `completions_by_key` seeks, `friends` PK and `friends_by_friend` |
  | ordinary sync (10 new rides) | 15 + progress | `classes_by_air` range, `completions` PK range |
  | full sync (every class, all my rides) | 1,193 | `classes` by challenge, `completions` PK range |
  | hand mark / RSVP / friend add / save power | 3 / 3 / 2 / 5 | primary-key seeks |
  | friend search | 19 / 307 / 1,007 | **SCAN riders** (`LIKE`), one row per rider |
  | group-ride card | 59 / 311 / 941 | `group_rsvps` PK by event + rider seek per reply (30% of riders reply) |
  | **snapshot rebuild**, 250-class challenge | 4.2k / 54k / 177k | `completions_by_key` for every rider's rides of the challenge |
  | account delete (cascade) | 986 | seeks on each table's account index |

  Per active rider-day, with today's mix of actions: about 15k–21k rows read before snapshot writes
  (matching today's 15.5k on the beta); 4.5M a month for today's riders, 89M at 300 (0.4% of 25B), 373M at
  1,000 (1.5%).

  Snapshot: a 250-class challenge's row is 16 KB at 17 riders, 122 KB at 300 and 386 KB at 1,000 (D1's limit
  is 2 MB); a full rebuild reads 4.2k, 54k and 177k rows. A full rebuild on every write (each sync and hand
  mark, 2.6 a rider-day today) would reach about 36% of the monthly D1 read allowance at 1,000 riders.
  Updating only the writing rider's entry costs about 1.7%, under a twentieth of that. The buddies MR chooses;
  this table holds either.
- **Writes:** None in this MR beyond the migration. Later, per active rider-day: about 40 rows written (sync 37
  per call today, hand mark 2, snapshot 2 per update, RSVP, saved power). 12k a month today, 213k at 300
  riders, 711k at 1,000 (1.4% of 50M). New indexes and the query each serves: `classes_by_key` (sync and
  buddies match rides by key), `classes_by_added` (`/me`: classes added since the rider's last sync),
  `classes_by_air` (ordinary sync reads classes near its rides), `classes_by_week` (a program's last week),
  `riders_by_username` (friend lookup, `/power-on`), `completions_by_key` (progress and snapshot rebuild),
  `manual_by_challenge` (progress, rebuild), `friends_by_friend` (who lists me; cascade),
  `group_rsvps_by_account` and `power_traces_by_time` (cascade; recent rides). Index writes double the rows
  written for `completions` (a few rows per rider a week); every other table is written rarely.
- **Cache policy:** None (no routes). Rider routes under `/rpz/api` will be `no-store`.
- **Crons and queues:** None.
- **Logs:** None.
- **R2:** None.
- **New D1 database, R2 bucket or queue:** None (`RPZ_DB` exists). Storage: 1.7 MB at 17 riders, 83 MB at
  1,000 riders with 300 matched rides each and a third saving power. Retention: `power_traces` is capped at
  5 rows per rider by the save; everything else goes with the account; no cron. Revisit at 500 MB.
- **New Cloudflare product, second Worker, or Workers Caching:** None.
- **New dependencies** and their bundle size: None.

## Core site

- [x] No query added to a core page, or: its plan and rows read are above, with the page's rows read and round trips before and after
- [x] A feature query on a core page runs in its own guarded round trip, and a test shows the page still answers 200 when that query throws (none added)

## Checks

- [x] `npm --prefix worker run check` and `npm --prefix worker run test:all` pass
- [x] Each new route has a round-trip assertion and a bad-input test; README **Pages** table updated (no new routes)
- [x] Nothing changed outside `worker/` (except `changelog.yaml`)
