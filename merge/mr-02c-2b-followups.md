Follow-ups to !56: the issues it left, and the review's remaining suggestions. Two commits; the second (friends) is
separate so it can be dropped if #58 goes another way.

### Changes
- **Size guard (closes #59).** No write grows a `buddies_snapshot` row past 1.9 MB (`SNAPSHOT_GUARD`; D1's limit is
  2 MB). A full row keeps its old data instead of failing, so the rider's own sync, hand mark or settings go
  through. Removing an entry is never blocked.
- **RSVP retention (closes #60).** The monthly cron deletes RSVPs for rides more than 14 days ago, one primary-key
  range per ride key. There is no daily cron, and nothing reads old rows.
- **Group-ride card.** Past 1,000 replies it reads mine and the newest, not the oldest.
- **Friend search.** An exact match no longer finds riders sharing with nobody.
- **CPU bench** committed as `scripts/bench-buddies-view.ts`, so the README's figures can be rerun.
- **Prose.** The list of writes is split into bullets (header and README).
- **Friends, second commit (refs #58).** When more than one account shares a username, nothing is added: 409 with
  `choices` (id, month joined, whether it has synced), and the page sends `pick` back. Riders sharing with nobody
  can't be added or picked. Jim chose this option on #58.

### Not done
- Friend-search rate limit: left for whatever rule `/power-on` gets, so both routes use one.

### Tests (each checked by breaking the code and seeing the test fail)
- A hand mark on a row at the guard returns 200, saves the mark and leaves the row unchanged; Nobody removal still
  works. Without the guard, the test fails.
- The monthly tick deletes old RSVPs and keeps recent ones (`test/scheduled.test.ts`). Without the cron call, the test fails.
- The prune is a primary-key range (plan checked).
- 1,005 replies: the card holds mine first, then the newest. With the old order, the test fails.
- Exact search doesn't find a Nobody rider. Without the filter, the test fails.
- Friends: one holder is added; two give 409 with choices; picking one adds it; a wrong pick, or a Nobody rider, gives 404. With
  the old add-all query, the test fails.

### Cost (`npm run measure:rows -- --rpz --riders 50,300,1000`)
| Route | Before | After |
|---|---|---|
| Stale sync rebuild | 46,444 / 246,281 / 805,041 | +1 each (the guard reads the built row once) |
| `POST /friends` add / remove | 41 / 32 | 43 / 33 (44 / 34 at 50 riders) |
| `GET /group-ride` | 170 / 396 / 1,027 | 171 / 397 / 1,028 |
| Prune | none | one range per ride key, monthly |

`npm run check` and `npm run test:all` pass on each commit.
