# Target system: cost figures (Sean's worker)

Rows read and written, and CPU, for the RPZ routes on Sean's worker, as measured for each MR. **Sean's repo is the
source of truth** (code, README, `migrations-rpz/`); this file describes interfaces only. Never copy his code here,
and never write his repo's address or owner (it is in the RPZ Challenges environment's description). How to work in
his repo and which sections each MR reads: MERGE.md ("Working in Sean's repo", "Target docs: reading map"). Why it is
this way: docs/DECISIONS.md. Section numbers (§1-§6) are kept from the old SOURDOUGH.md, so older references still
find them.

**Read by section, not whole.**

Contents: §6 Cost figures

## §6 Cost figures

How to rerun them: MERGE.md "Working in Sean's repo" (`npm run measure:rows -- --rpz`). Full method and older
figures: the MR texts in `merge/`.

### 2a routes (rows-read scenarios, Dec 8)
- Figures are the same at 50, 300 and 1,000 riders for every route. As a 300-ride rider: profile 54 (+ 1,302 for
  250-class progress in the same batch), progress 206 / 1,305 (1,000-ride rider: 264 / 1,818), join 51 (second join
  61), settings 57, challenge view 66, power switch 56, hand mark 7 / 6, power save 27 / 47, trace 5, `/power-on` 3,
  ordinary sync 240 (3 new in a 250-class challenge: 1,534), 500-ride part 1,492 with none new / 3,409 with 100,
  last part 2,864 (1,000-ride rider). Each difference from !54's table is explained in the MR text: !54's seed had
  15 type rules (grid order reads 23, not 8), measured a second join, and its sync files spanned fewer air-time
  ranges and started near the newest stored rides.
- A sync reads about 4 rows per air-time range of the file's classes (at most 40 ranges in an ordinary sync), and
  each part reads the rider's stored rides from its first ride on (a primary-key range): the first part of a
  re-sync by a 1,000-ride rider reads all 1,002. New riders have nothing stored, so their parts read almost none.
- 2b adds buddies, friends and group-ride scenarios to `RPZ_SCENARIOS` (scripts/lib/measure-rpz.ts; the seed already
  has friends and RSVPs); `--sql` measures draft statements against the seeded RPZ_DB.

### 2b: buddies, friends, group ride (Dec 8)
- **Figures** (each scenario names its rider; `measure:rows -- --rpz --riders 50,300,1000`): buddies view 15–20 rows at any count;
  rebuild 44k/244k/803k at 50/300/1,000 riders; entry about 2,900–3,600 rows (hand mark 3,551, ordinary sync with 3
  new 4,475, settings 969, join 958, start sharing 5,283); friends 15, search ≤ 43, add/remove 26/27; group ride
  125 + 3 per reply. Month at 1,000 riders ≈ 160M rows read (0.6% of 25B) vs up to ≈ 37B rebuilding on every write.
  Snapshot ≈ 550 bytes per sharing rider + class list: 402 KB at 700 sharing riders (250 classes), 2 MB at ≈ 3,600.
  View CPU (parse, filter, send; Node 22, method in the MR text): 0.8 ms at 210 sharing riders, 2.5–3 ms at 700
  (405 KB row, 335 KB answer). The earlier 1.6 ms / 240 KB didn't reproduce. Near the 3 ms average ceiling at 700:
  well past that on one challenge, split the row or cache the view.

### C2: progress pages (Dec 11)
- `measure:rows -- --rpz` (300-ride rider): `GET /profile?program=rpz-29` 267 rows (36-class program; challenge 3,
  classes 75, rides 130, hand marks 3; `challenges` scanned per statement, 4 rows); `?challengePage=PZ60Plus` 832
  (150 classes, hidden by default; before C2 that page needed `?challenge=` plus `/progress/:id`, two requests);
  for comparison `?challenge=CW-PZ` 1,358, `?progress=0` 56. One round trip each.
- `measure:rows` (core, local copy of production): the program page's zones trip 275 rows (`rpz-25`, index seeks
  only); `/challenges/:id`'s zones and mini graphs for 250 classes 3,145 rows (1,895 + 1,250; the only SCAN is the
  `json_each` list), once per 4 h per edge location since the page is cached.
- Dec 12 (`measure:rows -- --rpz`, new scenarios): `/challenges` 419 rows on `RPZ_DB` (counts every class of the
  active library challenges, 410 seeded); `/challenges/CW-PZ` 502 (the challenge, its 250 classes). Program page
  with the flag on: 331 → 606 rows, 1 → 2 trips, for every view (`no-store`, no cookie read). CPU of the flag-on
  page data: 0.026 ms (36 rides), 0.069 ms (100), Node 22 warm (bench script in the MR text). HTML +2.5 KB static
  + 9 KB data for 36 rides.
