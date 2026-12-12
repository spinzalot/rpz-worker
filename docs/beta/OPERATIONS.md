# Beta operations

How to build, ship, configure and look after the beta: deploys, account and secrets, local development,
releasing Rides Sync, usage and limits, and dated obligations. Procedures and current release values only; how
features behave is in docs/beta/ARCHITECTURE.md, merge tooling (Sean's worker) in MERGE.md.

Contents: Deploys · Account, secrets, variables · Local development and tests · Releasing Rides Sync ·
Usage and limits · Dated obligations · Fresh setup

## Deploys

- **Front end:** one static page, `spinzalot/redditpz` on GitHub Pages
  (https://spinzalot.github.io/redditpz/). Push to `main` → Pages deploys in ~1 min.
- **Back end:** Cloudflare Worker `rpz-worker` (Hono + Kysely) with D1 database `rpz`, repo
  `spinzalot/rpz-worker`. Push to `main` → Workers Builds runs `npm test`, applies D1 migrations,
  deploys (~2-3 min). URL: https://rpz-worker.spinzalot88.workers.dev/rpz/api
- **Check a deploy:** `gh api repos/spinzalot/<repo>/commits/<sha>/check-runs --jq '.check_runs[]|[.name,.conclusion]|@tsv'`

### Workers Builds settings (rpz-worker)

Every push to GitHub builds and tests the Worker on Cloudflare; a push to `main` then deploys it.
Same setup as sourdoughrides.com (its `worker/README.md`), adapted to this repo.

| Setting | Value |
|---|---|
| Repository | `spinzalot/rpz-worker`, root directory `/` |
| Production branch | `main` |
| Build command (every branch) | `npm config set --location=user "//greenflagged.dev/npm/:_authToken" "$GREENFLAGGED_NPM_TOKEN" && npm ci --silent && npm run check && npm test` |
| Deploy command (`main`) | `npm run db:migrate:remote && npx wrangler deploy` (migrates both `rpz` and, from Dec 12, `rpz-planner`: docs/planner/PLANNER.md) |
| Preview builds (other branches) | on |
| Preview command | `npx wrangler versions upload` (uploads a version, deploys nothing) |
| Build variables | `GREENFLAGGED_NPM_TOKEN` (encrypted), `NODE_VERSION` = `22.17.0` |

A failing check or test stops the build, so nothing broken deploys. New migrations apply on deploy;
D1 records which have run, so each runs once.

`npm run deploy` deploys by hand from a computer (it prints the workers.dev address); normally pushing to `main`
does it.

## Account, secrets, variables

- **Account:** Jim's Cloudflare account `c8caf6165980bd3f85421db160cf5739` (Workers Free plan).
- **Secrets** (Cloudflare dashboard › rpz-worker › Settings › Variables and Secrets, never in files or
  chat): `SESSION_SECRET`, `STRAVA_CLIENT_SECRET`, `DISCORD_CLIENT_SECRET`, `CF_ANALYTICS_TOKEN`
  (Account Analytics: Read), `FEEDBACK_WEBHOOK` (optional Discord webhook). Public ids are `[vars]`
  in wrangler.toml.
- `STRAVA_CLIENT_SECRET` can also be set with `npx wrangler secret put STRAVA_CLIENT_SECRET`.
- **`RPZ_ENABLED`** (`[vars]` in wrangler.toml, `"true"`): when it is anything else, the whole API answers 404
  (`src/rpz/api.ts`). A kill switch for the beta's API (see MERGE.md, cutover).
- **Google OAuth origins:** in Google Cloud Console (OAuth client), add the workers.dev address to the authorized
  JavaScript origins only once the page itself is served from it; while the page stays on GitHub Pages, the
  browser calls the Worker cross-origin, allowed by `ALLOWED_ORIGINS` in `wrangler.toml`.

## Local development and tests

Everyday commands (`npm ci`, `npm test`, `tsc`) are in CLAUDE.md; browser tests in redditpz/CLAUDE.md.
- `npx vitest run test/rpz/x.test.ts` (one file), `npm run dev` (local Worker), `npm run db:migrate:local`.
- After editing `tools/peloton-sync.js` (in redditpz): `sh tools/build-bookmarklet.sh` and
  `sh tools/build-shortcut.sh`; syntax check: `node -e "…new Function(script)…"`.
- Test migration SQL on a local sqlite copy before pushing.

## Releasing Rides Sync

`tools/peloton-sync.js` (redditpz) runs both as the bookmarklet and as the "Rides Sync" Apple Shortcut.

- **Shortcuts' "Run JavaScript on Webpage" stops a script within a few seconds** unless it calls `completion()`.
  peloton-sync.js calls `completion()` at once when it exists (the Shortcut), then keeps working in the page like
  the bookmarklet. Keep that when changing it.
- **Any change to peloton-sync.js:** rebuild the bookmarklet (`build-bookmarklet.sh`) AND the Shortcut
  (`build-shortcut.sh`), re-share the Shortcut from the Shortcuts app and put its new iCloud link in index.html
  (Sync panel) and help.html. When riders must update, bump `VERSION` in peloton-sync.js and
  `RIDES_SYNC_VERSION` in index.html together (older bookmarks/Shortcuts then get the update message). Current:
  v7 (Dec 9, `&pid=`; Dec 10: `&pid=` on `/power-on` too, same version); link
  https://www.icloud.com/shortcuts/a2ba2316dac04ce99cbca9fb5861d34b (Dec 10 build; shown on iPhone/iPad only).
  Each re-share makes a new link (a snapshot); old links keep serving the old code. Paste the code into the Shortcut from
  the file (raw GitHub or the file itself), not from chat: a chat copy came through cut short ("Unexpected end of script").

## Usage and limits

- Usage: Settings › Admin › Usage (rows read per rider per day; free plan 5M rows read/day). Cloudflare's own
  totals are imported with `CF_ANALYTICS_TOKEN` (`adminCfImport`).
- **Free plan limits**: 100k requests/day, 10 ms CPU/request, D1 5M reads / 100k writes per day.
- Beta feedback (💬 in Settings) is pinged to Jim's private Discord server through `FEEDBACK_WEBHOOK` (set Dec 5).

## Dated obligations

- **Before 2027-06-01:** switch Strava's `/oauth/deauthorize` to Strava's replacement (if the beta still runs).

## Fresh setup

Only for a new Cloudflare account or a rebuild from scratch (on a computer).

```sh
git clone https://github.com/spinzalot/rpz-worker.git && cd rpz-worker
npm ci
npx wrangler login                     # opens the browser; sign in to Cloudflare
npx wrangler d1 create rpz             # only for a fresh account: paste its database_id into wrangler.toml
npm run db:migrate:remote              # creates the tables
```
