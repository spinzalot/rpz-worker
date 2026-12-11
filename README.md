# RPZ Challenges: back end (Cloudflare Worker)

The back end of RPZ Challenges, a free tool for the r/redditPZ Peloton Power Zone community: program and challenge
progress from riders' Peloton rides, ride buddies, the Saturday group ride, and power over target-zone graphs.
Cloudflare Worker (Hono + Kysely) with a D1 database. The page itself is
[spinzalot/redditpz](https://github.com/spinzalot/redditpz).

**Status:** beta, frozen from Dec 11, 2026 (fixes only). Riders move to sourdoughrides.com on Dec 20, 2026; this
repo retires after a rollback window.

**Live:** https://spinzalot.github.io/redditpz/ (page) · https://rpz-worker.spinzalot88.workers.dev/rpz/api (API)

## Quick start

```sh
npm ci            # packages come from the Greenflagged registry (.npmrc); see docs/beta/OPERATIONS.md
npm test          # runs in the Workers runtime
npm run dev       # local Worker
```

Pushing to `main` tests, migrates and deploys (Cloudflare Workers Builds).

## Docs

| File | What |
|---|---|
| [CLAUDE.md](CLAUDE.md) | Start here: project guide, where to read next, rules (Claude Code loads it) |
| [ACTIVE_WORK.md](ACTIVE_WORK.md) | What is being worked on now |
| [FEATURES.md](FEATURES.md) | Merge schedule and backlog |
| [MERGE.md](MERGE.md) | The move into sourdoughrides.com |
| [PROMPTS.md](PROMPTS.md) | Session starters |
| [docs/beta/ARCHITECTURE.md](docs/beta/ARCHITECTURE.md) | The beta: layout, schema, API, how features behave |
| [docs/beta/OPERATIONS.md](docs/beta/OPERATIONS.md) | Deploys, secrets, Rides Sync releases |
| [docs/target/](docs/target/) | The target system on sourdoughrides.com: ROUTES.md, DATA.md, COSTS.md |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Decisions and their reasons |
| [docs/HISTORY.md](docs/HISTORY.md) | What happened when; [merge/](merge/) holds the MR texts |
