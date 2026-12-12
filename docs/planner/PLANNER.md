# RPZ Planner (program designer): back end

The planner drafts 6- and 9-week redditPZ Programs for the program designers (Blake, Clarisa). Its page lives in
the public repo **spinzalot/rpzplanner** (https://spinzalot.github.io/rpzplanner) and drafts in the browser
(`engine.js`; a draft is 0.3–2 s of CPU, far over a Worker's budget). This Worker only serves the class data,
behind sign-in. The spec it was ported from is `handoff/HANDOFF.md` in that repo; FEATURES.md 13 is the plan.

Status (Dec 12): built and tested locally on `claude/youthful-euler-od7ahm`; **not deployed**, the remote
`rpz-planner` database does not exist yet, and no real data is loaded (see "Before it goes live").

## Layout

| Path | What |
|---|---|
| `src/planner/api.ts` | Routes, mounted at `/planner/api` in `src/index.ts`; CORS; the catalog cache |
| `src/planner/access.ts` | Session from `Authorization: Bearer rpz1.…` (uses `src/rpz/session.ts`, no auth code of its own) |
| `src/planner/catalog.ts` | Builds the catalog JSON from the three tables |
| `src/planner/db.ts` | Table types, query builder, one-batch helper that also returns D1's rows read |
| `migrations-planner/` | PLANNER_DB schema (Sean's layout: one migrations folder per database) |
| `scripts/refresh-planner.mjs` | Sean's SQLite copy → SQL → `wrangler d1 execute` |
| `scripts/make-fake-planner-db.mjs` | A made-up database shaped like Sean's, for tests and local runs |
| `test/planner/api.test.ts`, `scripts/refresh-planner.test.mjs` | `npm test`; `npm run test:planner-refresh` |

## Database: PLANNER_DB (`rpz-planner`)

Its own D1, separate from the riders' RPZ_DB. `planner_classes` (one row per class; `zone_sec`, `seg` as JSON
text), `planner_programs`, `planner_program_rides`, `planner_meta` (`snapshot`, `loaded_at`, row counts),
`planner_admins` (allowlist). Columns and comments: `migrations-planner/0001_init.sql`. Only the catalog route
reads the catalog tables, so on sourdoughrides the same contract can be served from Sean's own database.

## API

Both routes are `GET`, from `https://spinzalot.github.io` (the `ALLOWED_ORIGINS` var, shared with the beta), with
the RPZ Challenges session in `Authorization: Bearer rpz1.…`. The page gets the session from `/rpz/api`'s
`signin` (Google) or reuses the beta's `rpzToken` in localStorage (same origin). Every `/planner/api/*` route:
**401** `{ok:false, error}` signed out, bad or expired session (`error: "SIGNIN_EXPIRED"`); **403** when the
session's `riderId` is not in `planner_admins`, with `riderId` and `name` in the body so a designer can send their
id to Jim; `PLANNER_ENABLED` other than `"true"` → 404.

- `GET /planner/api/me` → `{ok:true, allowed:true, riderId, name, snapshot}` (`snapshot` null before a load).
- `GET /planner/api/catalog` → HANDOFF.md's contract exactly (no `{ok,data}` wrapper):
  `{version:2, snapshot, classes:[{id,title,instructor,min,type,aired,tss,zoneSec,seg,purged,lang}],
  programs:[{slug,name,start,days,weeks,rides:[{week,day,id}]}]}`. 503 before the first load.
  - **Version:** `ETag` = `"<snapshot>@<loaded_at>"` (spaces → `_`). It includes `loaded_at` because a refresh can
    add a program without changing any class's `updated_at` (DECISIONS Dec 12).
  - `If-None-Match` with the current tag → **304**. Otherwise the Cache API copy for that tag (`X-Planner-Cache: hit`),
    else a build (`build`), cached 30 days under the tag. `Cache-Control: private, no-cache` (shared, not per-rider
    data, so the browser keeps it and revalidates); `ETag` is exposed to the page.
  - Each build logs one line: `{"planner":"catalog build","rowsRead",classes,programs,rides,bytes,ms}` (Workers Logs).
    The access check always runs first, so a 304 still needs a valid admin session.

Adding a planner admin (ids are the `riderId` the 403 shows, e.g. `discord:<id>` or `google:<sub>`; keep them
out of git):

```
npx wrangler d1 execute rpz-planner --remote --command "INSERT INTO planner_admins (rider_id, name, added_on) VALUES ('discord:123', 'Name', date('now'))"
```

## Refreshing the class data (Jim, Windows PowerShell)

Node 22.5+ (node:sqlite; older Node: `npm i --no-save better-sqlite3`), `npm ci` done, `npx wrangler login` once.
From the rpz-worker folder:

```
node scripts\refresh-planner.mjs C:\path\to\sean-copy.db --dry-run    # counts + SQL file only
node scripts\refresh-planner.mjs C:\path\to\sean-copy.db              # local D1 (wrangler dev)
node scripts\refresh-planner.mjs C:\path\to\sean-copy.db --remote     # the real database
```

It opens Sean's file read-only, extracts exactly what `extract.py` did (same SQL; Python's half-to-even rounding of
minutes; checked identical to extract.py's JSON on a made-up 1,500-class database), refuses data the tables would
reject (no snapshot, a class id twice, a repeated program slug), writes `.local/planner-refresh/planner-load.sql`
(git-ignored; statements under 50 KB), applies the planner migrations (wrangler asks before applying new ones on
`--remote`), loads the file (deletes, inserts, `planner_meta` last), and reads the counts and snapshot back. A
failed load: run it again. Never commit the .db, the SQL file or any JSON extract (all in `.gitignore`).

Local try-out without Sean's data: `npm run planner:fake-db`, then `node scripts/refresh-planner.mjs
.local/planner-refresh/fake-sean.db`, add a local admin with the command above (`--local`), `npx wrangler dev`
(needs `SESSION_SECRET` in `.dev.vars`).

## Usage and cost (for Sean's MR notes)

Measured locally Dec 12 on a made-up database the size of the real one (1,500 classes, 29 programs, 936 program
rides); repeat on staging or production after the first real load.

| Request | D1 | Other |
|---|---|---|
| `/me`, catalog 304 or Cache API hit | 1 round trip, 5 rows read (4 when not on the list): the allowlist row by key and 2 meta rows | one HMAC |
| Catalog build (once per refresh per Cloudflare location, or per request if the Cache API is unavailable) | 1 round trip, **2,494 rows read** | ~700 KB JSON (~100 KB gzipped); building the string 2.3 ms median, 3.1 ms p90 in V8, plus reading D1's result |
| Refresh (by hand, a few times per Program) | ~2,500 rows deleted + ~2,500 inserted (+ the `id` index) | ~600 KB SQL |

Expected use: 4 people, a few visits a day, each 1-2 requests (most catalog calls answer 304): roughly **10-50
requests a day**, under 250 rows read, plus about 2,500 rows per build after each refresh. Free plan: 100k
requests, 5M rows read and 100k written a day, so well under 1% of each. Storage: about 1 MB.

To check after the first deploy: the build's CPU time in Workers Logs (target under 10 ms; if it's close, the
refresh can also store the finished catalog as one `planner_meta` row, which D1 allows up to 2 MB), and whether the
Cache API answers on this Worker's host (`X-Planner-Cache: hit` on a second call). Without it every non-304
call rebuilds, which still fits the figures above.

## Before it goes live (Jim)

1. Sean's OK to host and refresh his class data on Jim's Cloudflare account.
2. Create the database: `npx wrangler d1 create rpz-planner`, put its `database_id` in `wrangler.toml` (the
   placeholder until then makes deploys and preview builds of this branch fail). `npm run db:migrate:remote` now
   applies both databases' migrations, and the Workers Builds deploy command already runs it.
3. Merge to `main` (deploys), then `--remote` refresh, then add the four admins.
4. **Depends on the beta Worker:** planner sign-in uses `/rpz/api` `signin`, so turning `RPZ_ENABLED` off or
   retiring rpz-worker after Dec 20 turns the planner off too (MERGE.md "Goal and end state").
5. **Discord sign-in** from the planner page doesn't work yet (the Worker sends one fixed `DISCORD_REDIRECT_URI`,
   the redditpz page); Google does. Fixing it needs a second redirect in the Discord app and a small Worker change.
