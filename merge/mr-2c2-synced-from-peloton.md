<!-- MR description for Sean's repo, branch claude/rpz-synced-from-peloton → main (commit d2aad440, one commit on
     9008c0f7, !57's merge). Title: "RPZ: synced from Peloton (Peloton user id on syncs, /power-on, friend adds)"
     MR A of the Dec 10 schedule. Opened as MR !59 on Dec 10 (Jim's go).
     `check` and `test:all` passed locally on the identical tree (Dec 10, Node 22: 1,720 pool tests, 163 Node tests,
     script tests); the pushed tree was downloaded and diffed against it (identical). No Workers Builds status has
     reached GitLab since Dec 3. Figures: `npm run measure:rows -- --rpz --riders 50,300,1000`, 2026-12-10, on this
     branch and on main. Every "Broken by" below was done and the named test failed (41 breaks, all caught). -->
Your Dec 10 answers on "verified by sync", built: Rides Sync sends the Peloton account it read, the server marks
the account "synced from this Peloton account", and friend adds and `/power-on` use the Peloton user id instead of a
typed name. Linking accounts and the page are not in this MR.

## Findings

- **A newer sync takes the id** (your answer): the other account's id is cleared first in the same batch, and it
  keeps its name and rides. A forged sync can't lock the real rider out: their next sync takes the id back. A
  shared id never links or merges anything.
- **Refused before any write, on every part of a full sync:** rides whose Peloton name isn't the rider's while the
  account has no id, and rides from another id once it has one (409, "Nothing was synced").
- **Renames follow the id**, except into a name another account holds: the old name stays and the notice says so.
- **The buddies snapshot carries the check.** Each entry gains `s` (1 or 0). The update join and settings already
  run now also rewrites `u` (the username) and `s`. A sync runs it only when the name or check changes, for both
  accounts when an id moves. Entries without `s` read as 0, which is true today (no one is synced), so no row needs
  deleting.
- **Cost of an ordinary Rides Sync sync once synced: +3 rows read, no write** (243 vs 240). The first sync, a rename
  or a takeover also rewrites the rider's entries: 1,162 / 1,161 / 2,084 rows, about once per rider.
- **Friend add:** several accounts share a name and exactly one is synced → that one is added, no picker. The
  picker's choices now say `rides` (has synced rides; was `synced` in !57) and `synced` (this flag). Synced
  holders are offered first.
- **Wording** is "synced from this Peloton account" throughout; nothing says verified.

## What

**Migration `migrations-rpz/0005_peloton_account.sql`:** `riders.peloton_user_id` and `riders.synced_on` (both
nullable), and `riders_by_peloton_id`, unique where `peloton_user_id` is set. Written once per rider (first sync),
and again only when an id moves.

**`POST /rpz/api/sync`** takes `pelotonUserId` (32 hex) and `pelotonUsername`, both or neither. Anything else is 400
with no round trip. The rule (`pelotonCheck` in `src/rpz/riders.ts`, the beta's `verification()` with Sean's Dec 10
answers):

| Account | Sync carries | Result (`peloton.status`) |
|---|---|---|
| no id | its own name, any case | id and time stored, Peloton's casing taken (`new`); takes the id if another account held it |
| no id | another name | 409, nothing written |
| has the id | same name / casing only | nothing (`synced`) / casing follows (`synced`) |
| has the id | a new name nobody else holds | renamed (`renamed`) |
| has the id | a new name another account holds | name kept, notice (`kept`) |
| has another id | anything | 409, nothing written |

- The answer adds `peloton: { status, notice }`; the profile's rider adds `synced`, `syncedOn` and `pelotonUserId`
  (own only).
- The id goes with whichever part brings it; `last_sync_on` still waits for the last part.
- Two syncs taking one id at the same moment: the unique index stops one → 409 "Sync again".

**`synced` on every route that lists riders:** `GET /friends` (true when any account under the name is),
`GET /friends/search` (now `results: [{ username, synced }]`, objects instead of strings; no page reads it yet),
`GET /buddies/:id` riders, group-ride `rsvps`, and `POST /friends` choices.

**`GET /rpz/api/power-on?u=&pid=`:** by Peloton id first (`riders_by_peloton_id`); only when no account has it, by
username, leaving out accounts synced from another id. Without `pid` (older Rides Sync), by username as before. A
malformed `pid` is ignored. Still one round trip, 0 with no usable input.

**Also:** `RpzScenario` has an optional `teardown`. The new scenarios use it to put back ids and names, so `--only`
and the order still don't matter. `test/helpers/rows-read-d1.ts` also records `rows_written`. README "RPZ rider
data" has a new "Synced from Peloton" part and updated Routes, Buddies, Friends, Usernames and Schema rules.

## What the tests pin

Each was checked by breaking it and seeing the named test fail (`test/rpz-rider.test.ts`, `test/rpz-buddies.test.ts`,
`test/measure-rpz.test.ts`):
- **Pair or nothing, 0 round trips:** id only, name only, bad id, uppercase id, bad name, non-string. Broken by:
  accepting one alone; dropping the id regex.
- **Refusals write nothing** (rider row and ride count unchanged): another name before the first sync, another id
  after it, a refused first part. Broken by: removing each refusal; writing the id only with the last part.
- **First sync:** id, time, casing, the notice line in the report; a later sync keeps the first time. Broken by:
  dropping the casing; re-stamping `synced_on`; dropping `synced` from the profile; dropping the notice line.
- **Renames:** kept when held, renamed otherwise, casing follows. Broken by: each branch.
- **Takeover:** the other account loses id and time, keeps its name; the next sync takes it back. Broken by: not
  clearing the id; not finding the holder; clearing it after the rider's update (unique error).
- **Race:** another account takes the id between the two round trips → 409, no rides stored. Broken by: dropping
  the catch; a non-unique index.
- **Cost:** a Rides Sync sync reads 3 rows more than a file, in the first round trip, and writes no more. Broken by:
  always rewriting the entries (written 3 instead of 1).
- **Snapshot:** after a first sync that touches no challenge, a rename and a takeover, both accounts' `u` and `s`
  are right in every challenge, and the rows equal a fresh rebuild. Broken by: dropping the rider's update, the
  other account's update, `u`, `s` in the update, `s` in an entry, `s` in a rebuild.
- **Lists:** friends, search (prefix and exact, a synced holder read first), buddies and group ride carry `synced`;
  a name two accounts share is synced when either is, checked both ways round. Broken by: each flag; dropping the
  "either" merge in friends and in search; dropping the exact lookup's order.
- **Friend add:** one synced holder is added (route and SQL agree); two synced → 409 with choices, synced first; a
  synced holder past the oldest 10 is offered and pickable; a synced holder sharing with nobody doesn't count.
  Broken by: the route's old rule, the SQL's synced clause, "one" → "at least one", the Nobody filter, either
  ordering, the `rides` field.
- **`/power-on`:** the id decides alone; the name fallback skips accounts synced from another id; a malformed `pid`
  falls back to the name. Broken by: dropping the id query, the skip, and "the id decides alone".
- **Scenarios match the routes**, and the new ones hit their cases (statuses `new` / `synced` / `renamed` / `new`
  taking from rider 1; power-on on by id; the twin add listed), with every teardown leaving no id set.
- **Plans:** the new reads are seeks on `riders_by_peloton_id` and `riders_by_username` (no scan).

## Cost (worker/AGENTS.md, "The budget")

`npm run measure:rows -- --rpz --riders 50,300,1000`, on main (9008c0f7) and on this branch; the same at every
rider count unless three figures are given.

| Route (scenario's rider) | main | this MR | Why |
|---|---:|---:|---|
| `POST /sync` from Rides Sync, already synced (300 rides, 30, none new) | 240 (as a file) | 243 | who holds the id (1), who holds the name (2) |
| the same, first time | — | 1,162 | + the rider's entries in 4 challenges (once per rider) |
| the same, renamed on Peloton | — | 1,161 | + the rider's entries |
| the same, taking the id from rider 1 | — | 2,084 | + both accounts' entries |
| `GET /power-on?u=&pid=` (synced rider) | 3 (by name) | 5 | the id seek, then the name seek |
| `POST /friends`, two holders, one synced | — | 52 / 51 / 51 | the synced holders counted (`riders_by_username`) |
| `GET /friends/search?q=PelotonRider_1` | 21 / 43 / 43 | 23 / 45 / 45 | the exact-name lookup reads every holder to put a synced one first |
| `POST /settings` (1,000 rides) | 982 | 985 | the entry update also writes `u` and `s` |
| `POST /join` again (300 rides) | 986 | 989 | the same |

Every other scenario is unchanged.

- **Month at 1,000 riders** (588 syncing daily, the beta's rate): +3 rows a sync and +2 a `/power-on` ≈ 90k rows
  read; first syncs ≈ 1.2M once (1,000 × 1,160). Under 0.01% of 25B. Rows written: one more per rider once, and 1 +
  snapshot rows when an id moves (rare). Requests and CPU: unchanged (same routes, same round trips).
- **Storage:** two short columns per rider and a partial index (only synced riders); 6 bytes per snapshot entry.
- **Cache policy:** `no-store`, like every `/rpz` path. **Crons, queues, logs, R2:** None.
- **New D1 database, R2 bucket or queue; new Cloudflare product; new dependencies:** None.

## Core site

- [x] No query added to a core page
- [x] A feature query on a core page runs in its own guarded round trip (none added)

## Checks

- [x] `npm --prefix worker run check` and `npm --prefix worker run test:all` pass
- [x] Bad input: 400 with no round trip (sync's pair; `/power-on` without a usable `u` or `pid` answers no with
  none); README Pages table (`/power-on`) and "RPZ rider data" updated
- [x] Nothing changed outside `worker/`

🤖 Generated with [Claude Code](https://claude.com/claude-code)
