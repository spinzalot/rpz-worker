<!-- MR description for Sean's repo, branch claude/rider-routes-2b → main (commit a863ed71, one commit on
     cf9e0a01, the !55 branch: until !55 merges this MR also shows !55's commit).
     Title: "RPZ phase 2b: buddies, friends and the Saturday group ride"
     Not opened yet (Jim opens it when he says so). `check` and `test:all` passed locally on the identical tree
     (1,680 pool tests, 163 Node tests); no Workers Builds status has reached GitLab since Dec 3.
     Figures: `npm run measure:rows -- --rpz --riders 50,300,1000`, 2026-12-08, Node 22, wrangler 4.124. -->
## What and why

Phase 2b of the RPZ merge: ride buddies, friends and the Saturday group ride, on 2a's routes and session. It is
built on !55 (the `measure:rows --rpz` scenarios), so until !55 merges this MR shows that commit too.

| Route | Does |
|---|---|
| `GET /rpz/api/buddies/:id` | the challenge's classes, and each other rider the viewer may see with the classes they have done |
| `GET /rpz/api/friends` | the rider's friends list: each username once, whether it shares with the rider, how many accounts use it |
| `GET /rpz/api/friends/search?q=` | usernames starting with `q` among riders sharing with everyone, plus exactly `q` among all (≤ 20) |
| `POST /rpz/api/friends` | `{ username, on }`: list or unlist every account using that name; answers the list |
| `GET /rpz/api/group-ride?key=sat` | the next group ride: the program class for its day, and the RSVPs |
| `POST /rpz/api/group-ride` | `{ eventId, status }`: In, Maybe, Out, or `""` to take it back; answers the card |

Same rules as 2a: session cookie (401), input checked before any D1 work (400, no round trip), 409 before
joining, plain JSON errors, one round trip each (the buddies view takes a second only to rebuild its snapshot).

### Buddies: the snapshot, and the choice !53 left to this MR

`buddies_snapshot` (from !53) holds one row per challenge: the challenge's classes (not retired, not type Other,
in `seq` order) and, for each rider sharing with Everyone or Friends, their username, Discord name, visibility and
the classes they have done, as indexes into the class list. Riders sharing with nobody have no entry. A class is
done exactly as on the progress page: a ride of its key inside the count window (twins sharing a key take one
ride each), or a hand mark. Its shape is documented at the top of `src/rpz/buddies.ts`.

**Each write rewrites only the writer's entry; the whole row is rebuilt only when it is missing or stale.** The
entry is computed inside D1 in the same statement that writes it (`json_set` / `json_remove` on the row), so
nothing is read first and two writers can't lose each other's change. The hooks, each in its route's existing
batch:

- `/sync`: each challenge its new rides count in (on every part of a full sync, as each part stores rides);
- `/manual`: that challenge;
- `/join` and `/settings`: every row (a shared entry gets only its new name and visibility; Nobody removes it;
  sharing again computes it);
- `/delete`: the entry is removed from every row before the account (the snapshot has no foreign key to
  `accounts`, as your !53 review pointed out).

An entry costs about 2,900 to 3,600 rows for a 250-class challenge. That covers comparing the stored class list
with the live one, plus a `completions_by_key` seek and a `manual` seek per class. A whole-row rebuild reads every
sharing rider's rides of the challenge's classes: 44k, 244k and 803k rows at 50, 300 and 1,000 riders.

**When a row is stale.** A row is stale when its classes or dates no longer match the challenge's.
- **Sync:** knows the count window, so it rebuilds a stale or missing row in the same statement.
- **Hand mark, join, settings:** don't know the window, so they empty a stale row (`{}`).
- **Buddies view:** rebuilds a missing or emptied row, or one whose dates changed, in a second round trip.
- **Migrations:** one that adds, retires or changes a challenge's classes should delete that challenge's row
  (README now says so). The write-time comparison catches one that forgets.

**The view** reads the snapshot row, the challenge and the viewer's friends rows in both directions: about 20
rows at any rider count. It sends every other rider the viewer may see (Everyone; Friends: only riders who list
the viewer) with their done list. The page leaves out the classes the viewer has done, since it already has
their progress; Jim chose that over working out the viewer's own done list on the server (about 800 more rows
per view).

### Friends and the group ride

- **Friends** are one-way lists, as in the beta: a Friends-only rider is seen by the riders they list.
  Usernames aren't unique (!53), so adding a name lists every account that uses it. The list shows the name once
  with `accounts: n`, so the page can warn.
- **Friend search** matches the start of a username, a range on `riders_by_username`, instead of the beta's
  `LIKE '%q%'` scan (Jim's choice, per AGENTS.md rule 6). It searches riders sharing with everyone, plus an exact
  match among all riders, so a Friends-only rider can be found by full name. Fewer than 2 characters, or
  characters no username has, answer `[]` with no round trip.
- **Group ride:** the beta's card (`GROUP_RIDES`, the Saturday ride at 9:59 AM Central on the program class for
  the day; the card stays on a ride until 3 hours after the start).
  - **Who is named:** RSVPs now follow visibility, per the `riders.visibility` comment in !53 and Jim's choice.
    A reply is named to riders the replier's visibility allows, and always to the replier; the rest are counted
    in `others: { in, maybe }`.
  - **Old rides:** an RSVP for a ride no longer shown answers 409.

**Response shapes** (the UI phase adapts):
- the buddies view sends done lists, not per-class buddy names;
- friends entries carry `accounts`;
- the group ride adds `others`.

## Cost (worker/AGENTS.md, "The budget")

All figures are rows read per request from `npm run measure:rows -- --rpz --riders 50,300,1000`. Unless named,
they are for a 300-ride rider and the same at every rider count.

| Route | Before (2a) | Now | Notes |
|---|---:|---:|---|
| `GET /buddies/CW-PZ` (250 classes) | — | 15 / 20 / 16 | at 50 / 300 / 1,000 riders: the row, the challenge, the viewer's friends rows |
| the same, row missing: rebuilt | — | 44k / 244k / 803k | once per challenge after a class migration, or before its first view |
| `POST /manual` on / off | 7 / 6 | 3,551 / 3,550 | + the entry (3,544) |
| `POST /sync`, ordinary, 3 new in CW-PZ | 1,534 | 4,475 | + the entry (2,941) |
| `POST /sync`, part with 100 new / last part | 3,409 / 2,864 | 7,071 / 6,526 | + the entry |
| `POST /sync`, ordinary, CW-PZ row stale | — | 46k / 246k / 805k | the sync rebuilds it |
| `POST /settings` | 57 | 969 | + 912: name and visibility in 4 rows (each row's class list compared) |
| `POST /settings`, Nobody → Everyone | — | 5,283 | an entry made in each of the 4 challenges |
| `POST /join` (first / again) | 51 / 61 | 958 / 973 | + the same check of 4 rows (a new rider shares with nobody: no entry) |
| `GET /friends` | — | 15 | 5 friends |
| `GET /friends/search?q=PelotonRider_1` | — | 21 / 43 / 43 | the widest prefix in the seed (111 names at 1,000) |
| `POST /friends` add / remove | — | 26 / 27 | |
| `GET /group-ride` | — | 170 / 396 / 1,027 | 125 + 3 per reply to that ride; the seed has a third of riders replying (300 at 1,000) |
| `POST /group-ride` | — | the card + 4 | |

- **Plans.** `test/rpz-rider.test.ts` and the new `test/rpz-buddies.test.ts` check every statement's plan. The
  only scans allowed are:
  - the small tables (`challenges`, `type_rules`, `buddies_snapshot`: a row per challenge);
  - one challenge's classes, already read by primary key (`k`, the window functions that number them);
  - the request's JSON list;
  - in the sync's rebuild branch only, `riders` (every sharing rider is in the row).

  The entry's read is pinned:
  - `SEARCH m USING COVERING INDEX completions_by_key (class_key=? AND account_id=?)`;
  - `SEARCH h USING PRIMARY KEY (account_id=? AND challenge_id=? AND peloton_class_id=?)`, one each per class.

  Search is `SEARCH r USING INDEX riders_by_username (peloton_username>? AND peloton_username<?)`.
- **Baseline and the month at 1,000 riders.** Today's usage is the beta's 17 riders, on Jim's account, not
  yours. Estimates use the beta's rate: 588 riders active a day, 2.6 snapshot writes each a day, and a guess of 3
  buddies views, 2 group-ride cards and 1 friends call each a day.
  - **Rows read:**
    - entries: 588 × 2.6 × 30 × 3,300 ≈ 150M;
    - views: 588 × 3 × 30 × 20 ≈ 1M;
    - group ride: about 7M with 30 replies a ride;
    - rebuilds: 803k per challenge per class migration, a few a month.

    About 165M a month, **0.7% of 25B**. Rebuilding on every write instead (the !53 estimate) would be about 9B,
    36%.
  - **Rows written:** about 46k entry writes a month (one row each) plus RSVPs and friends, under 0.1% of 50M.
    Each entry write rewrites the whole row in storage, up to about 400 KB at 1,000 sharing riders. D1 bills it as
    one row, but it is a larger write than most.
  - **Requests:** about 106k a month, 1% of 10M.
- **CPU.**
  - **Buddies view:** about 1.6 ms to parse, filter and send a 700-rider snapshot (Node 22, warm). The answer is
    about 240 KB before compression.
  - **Other routes:** little CPU. The entry and rebuild run inside D1, not the Worker.
- **Storage:** the row is about 550 bytes per sharing rider plus the class list: 143 KB at 210 sharing riders,
  402 KB at 700 for a 250-class challenge. It passes 1 MB at about 1,800 sharing riders on one challenge, and D1's
  2 MB limit at about 3,600. README "Size and retention" updated (it said 375 bytes; that estimate had no class
  list or names).
- **Writes on read paths:** a rebuild when the view finds the row missing or stale. Once per challenge per class
  migration; the alternative was showing a stale list.
- **Cache policy:** `no-store`, like every `/rpz` path. `test/cache-purge.test.ts` lists both new POSTs under
  "writes RPZ_DB, which no cached page reads".
- **Crons and queues:** None.
- **Logs:** None.
- **R2:** None.
- **New D1 database, R2 bucket or queue:** None (the 2a tables; no migration).
- **New Cloudflare product, second Worker, or Workers Caching:** None.
- **New dependencies** and their bundle size: None. `src/rpz/buddies.ts` adds about 26 KB of source (most of it comments and SQL).

## Core site

- [x] No query added to a core page, or: its plan and rows read are above, with the page's rows read and round trips before and after
- [x] A feature query on a core page runs in its own guarded round trip, and a test shows the page still answers 200 when that query throws (none added)

## Checks

- [x] `npm --prefix worker run check` and `npm --prefix worker run test:all` pass
- [x] Each new route has a round-trip assertion and a bad-input test; README **Pages** table updated
  (`/buddies/:id`'s second trip), and README "RPZ rider data" (Routes, Buddies, Friends, Group ride, Size)
- [x] Nothing changed outside `worker/` (except `changelog.yaml`)

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01PV8gH7YWGXueabnnuQ6eSc
