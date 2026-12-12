<!-- MR description for Sean's repo, branch claude/rpz-c2-progress-pages → main (4 commits on dd4f3a45, !61's merge).
     Title: "RPZ: front end, part 2 (progress on Program pages, Challenges pages, hand marks)"
     MR C2 of the Dec 10 schedule. Pushed Dec 12 (876f4f53, 15908df2, 412dbafa, d714af2d); the pushed tree was
     downloaded and diffed against the tested one: identical (494 files). `check` and `test:all` passed locally on
     that tree (1,813 pool tests, 168 Node tests, script tests). Figures: `npm run measure:rows [-- --rpz]`,
     measured Dec 11 and again Dec 12 on the rebased tree (unchanged). NOT OPENED: waits on Jim's go. -->
Part 2 of the RPZ front end: a signed-in rider sees their progress on a Program's own page and on new Challenge
pages, and can mark a class done by hand. It also clears what the two !61 reviews left open (first and last commit).
Still behind `RPZ_SIGNIN`; with the flag off every page is byte for byte as before (your parity tests).

Key: **Option B** is the Program page layout Jim chose (card, calendar, pane, lists); **C1** was !61, **D** is the
social MR (buddies, Graph ⚡ on these pages), **E** the rider move (Dec 18-20).

## Findings

- **Program pages stay cached for everyone.** `/program/:friendlyName` gains the ☰ navbar and a head loader that
  fetches `rpz.js` only for a browser that has signed in (`rpzName`) or holds a handoff; others make no request.
  It holds space for progress only on pages the rider's challenges link to (`rpzPages`), so other visitors and
  unlinked pages don't jump.
- **Progress is one round trip:** `GET /profile?program=<friendlyName>` and `?challengePage=<id>` answer the profile
  and that page's progress together: 267 rows for a 36-class program, 832 for a 150-class challenge (300-ride rider,
  `measure:rows -- --rpz`, Dec 12). Bad input is 400 with no round trip.
- **Zone strips come from a guarded second trip** on the `DB` side (275 rows for `rpz-25`, `measure:rows`, Dec 11); if it fails
  the page has no strips and still answers 200. Challenge pages' strips and mini graphs: a third guarded trip
  (3,145 rows for 250 classes, Dec 11); a failure marks the page `degraded`, so it isn't cached.
- **Programs link to their challenge through a new nullable column**, `challenges.site_program` (migration 0006, no
  index; values come with E and the Program 30 MR). A Program challenge with one opens its Program page
  (`/challenges/:id` → 302).
- **New `/challenges` and `/challenges/:id`:** active library challenges, classes newest first (no retired or
  Other), cached for everyone (`page` policy); a signed-in rider gets the card, list and hand marks. Unknown,
  retired or bad ids are 404. ☰ gains "Challenges" after Programs.
- **Hand marks** (✓ Mark done / Undo mark) use the existing `POST /manual` on classes the rider hasn't ridden.
- **Rides Sync lands back on the page the rider last viewed:** `/programs` with a handoff forwards to the last page
  that drew progress (`location.replace`), which syncs after its progress loads. It stays on `/programs` when the tab
  can't keep the rides or the last forward never reached a page that ran the script.
- **Settings › Classes switches now apply** (retired classes, Peloton program rides, 🧠 Tips, ℹ️ Background).
- **!61's first review, six suggestions** (first commit, each with a test): a workouts file's reach is its newest
  ride (so a stale file no longer hides later rides); parts are sized in UTF-8 bytes; a corrupt compressed link is
  "damaged"; a 409 lets the rides go; blocked `sessionStorage` keeps the handoff in the address; a failed profile
  load shows the error, not Sign in.
- **!61's re-review, the rest** (last commit): sign-out shows its error; Stop syncing retries rides the tab kept;
  Delete clears this browser's `rpz*` keys, as its text says; "iPhone or iPad", no hard-coded Dec 20; Help no
  longer says every page has the menu; Privacy adds Strava's 10-minute cookie, the call to Strava on delete, and
  that Stop syncing keeps the Peloton id (your f61948ab keeps it as `lost_peloton_user_id`); README lines for the
  kept-rides exception, `immutable` by path, and a forged id after a forget; `SYNC_MAX_*` moved to
  `sync-limits.ts` so the Node test imports them (no `eval`); the loader's source-text test is gone.
- **Not done from the reviews:** the deflate size cap (a bomb only freezes the tab that opened the link) and a CSP
  nonce for the inline loaders (no CSP yet).
- **Left for later:** Graph ⚡ and buddies on these pages (D); a "My programs" ☰ item (polish); `site_program`
  values (E, Program 30).

## What

| File | Change |
|---|---|
| `migrations-rpz/0006_challenges_site_program.sql` (new) | nullable `challenges.site_program` |
| `src/rpz/progress-pages.tsx`, `progress-queries.ts` (new) | Program page progress, `/challenges` pages, their queries |
| `src/rpz/rider-api.ts`, `riders.ts` | `?program=`, `?challengePage=`; `sitePage` on challenges |
| `src/rpz/assets.ts` | `PROGRAM_LOADER`, `CHALLENGE_LOADER`; version |
| `src/rpz/sync-limits.ts` (new) | `SYNC_MAX_RIDES`, `SYNC_MAX_BODY` |
| `src/pages/programs.tsx`, `src/views/program-page.tsx`, `src/rpz/menu.ts` | navbar, loader, ☰ "Challenges" (flag on) |
| `public/js/rpz.js` | progress, calendar, pane, lists, marks, forwarding; the review fixes |
| `src/rpz/pages.tsx` | Help, What's new, Privacy |
| `scripts/lib/measure-*.ts` | `?program=` / `?challengePage=` scenarios; `EXTRA_TRIPS` for the guarded trips |
| `README.md`, `wrangler.toml` | routes, pages, cache table; the flag's page list and migration 0006 |
| tests | `test/rpz-progress-pages.test.ts`, `scripts/test/rpz-progress-script.test.ts` (new); rider, sync, pages, settings, signin, cache-purge, measure, client |

## What the tests pin

- **Breaks:** each condition in the new code changed in turn by a script and the tests run: **87 of 87 caught**
  (12 on the first review's fixes, 67 on the pages and queries, 8 on the re-review's). The first pass on the pages
  missed 9; each is now tested.
- **Reviewer pass:** our `/code-review` found 9 (3 important: a stuck handoff after a page that's gone, a class
  listed twice counted twice, the join prompt on unlinked pages); all fixed with tests. Hand security pass: every
  inserted string goes through `esc()`, ids through `encodeURIComponent`, page data through `scriptJson`;
  forwarding only to `/program/…` and `/challenges/<id>`.
- **No outside service is called**, so no failure table beyond D1: the guarded trips' failures are tested (no strips,
  200; Challenge page `degraded`, not cached).
- Flag off: Program pages, `/programs` and the menu byte for byte as before; `/challenges*` 404.
- `measure:rows`: the new scenarios, and the guarded trips checked against the pages (`test/rpz-progress-pages.test.ts`).
- Browsers (Chromium; iPhone, iPhone sideways, Pixel, desktop): card, calendar, pane and lists checked by eye, Dec 11.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
