import { it, expect, beforeAll } from 'vitest';
import { env } from 'cloudflare:workers';
import { apiSync, apiMe, type RpzEnv } from '../../src/rpz/api';
import { seed, ME } from './fixture';
// A challenge whose added classes an ordinary sync couldn't cover keeps owing a full sync until one is done,
// even after later ordinary syncs (the app asks only when the rider shows that challenge).
const e = env as unknown as RpzEnv;
const user = { sub: '111', email: 'me@example.com', name: 'Jim' };
const HEADER = 'Workout Timestamp,Live/On-Demand,Instructor Name,Length (minutes),Fitness Discipline,Type,Title,Class Timestamp,Total Output';
const ride = (day: string) => `${day} 06:00 (-06),On Demand,Ben Alldis,30,Cycling,,30 min Pop Ride,${day} 05:00 (-06),200`;
const file = (...days: string[]) => [HEADER, ...days.map(ride)].join('\n');
const FROM = 1796000000;   // Nov 29 2026: the app's cutoff (a week before my newest ride)
const add = (id: string, ch: string, air: number) => e.RPZ_DB.prepare(
  `insert into classes (challenge_id, peloton_class_id, class_key, title, instructor, length_min, type, air_epoch, added_on, source, seq)
   values (?, ?, ?, 'x', 'Denis Morton', 45, 'PZ', ?, '2026-12-05', 'Library', 900)`).bind(ch, id, air + '|45|' + id, air).run();
const owed = async () => (await apiMe(e.RPZ_DB, ME, user)).rider!.fullOwed;

beforeAll(async () => {
  await seed(e.RPZ_DB);
  await e.RPZ_DB.prepare("update riders set last_sync_on = '2026-12-03T10:00:00.000Z' where rider_id = ?").bind(ME).run();
});

it('a recently aired class added since my last sync is covered by an ordinary sync', async () => {
  await add('recent', 'CW-PZ', 1796365800);   // Dec 4, after the cutoff
  await apiSync(e.RPZ_DB, ME, user, file('2026-12-05'), { full: false, from: FROM });
  expect(await owed()).toEqual([]);
});

it('an older class added since my last sync leaves that challenge owing a full sync', async () => {
  await e.RPZ_DB.prepare("update riders set last_sync_on = '2026-12-04T10:00:00.000Z' where rider_id = ?").bind(ME).run();
  await add('old', 'OLD', 1722229200);         // July 2024, a hidden-by-default challenge
  await apiSync(e.RPZ_DB, ME, user, file('2026-12-06'), { full: false, from: FROM });
  expect(await owed()).toEqual(['OLD']);
});

it('later ordinary syncs keep it owing (once the added class is no longer "new since my last sync")', async () => {
  await e.RPZ_DB.prepare("update classes set added_on = '2026-11-01' where peloton_class_id = 'old'").run();
  expect((await apiMe(e.RPZ_DB, ME, user)).challenges.find((c) => c.id === 'OLD')!.addedAirFrom).toBe(0);
  await apiSync(e.RPZ_DB, ME, user, file('2026-12-07'), { full: false, from: FROM });
  expect(await owed()).toEqual(['OLD']);
});

it('a full sync clears it', async () => {
  await apiSync(e.RPZ_DB, ME, user, file('2026-12-07'), { full: true });
  expect(await owed()).toEqual([]);
});

it('an older page (no full flag) sending a big file counts as a full sync', async () => {
  await e.RPZ_DB.prepare("update riders set full_owed = 'OLD' where rider_id = ?").bind(ME).run();
  const days = Array.from({ length: 160 }, (_, i) => new Date(Date.UTC(2024, 0, 1) + i * 864e5).toISOString().slice(0, 10));
  await apiSync(e.RPZ_DB, ME, user, file(...days));
  expect(await owed()).toEqual([]);
});
