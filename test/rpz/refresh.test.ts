import { it, expect, beforeAll } from 'vitest';
import { env } from 'cloudflare:workers';
import { apiMe, type RpzEnv } from '../../src/rpz/api';
import { seed, ME } from './fixture';

const e = env as unknown as RpzEnv;
const user = { sub: '111', email: 'me@example.com', name: 'Jim' };
const add = (id: string, air: number, on: string) => e.RPZ_DB.prepare(
  `insert into classes (challenge_id, peloton_class_id, class_key, title, instructor, length_min, type, air_epoch, added_on, source, seq)
   values ('CW-PZ', ?, ?, 'x', 'Charlotte Weidenbach', 45, 'PZ', ?, ?, 'Library', 999)`).bind(id, air + '|45|' + id, air, on);
const cw = async () => (await apiMe(e.RPZ_DB, ME, user)).challenges.find((c) => c.id === 'CW-PZ')!;

beforeAll(async () => {
  await seed(e.RPZ_DB);
  await e.RPZ_DB.prepare("update riders set last_sync_on = '2026-12-03T10:00:00.000Z' where rider_id = ?").bind(ME).run();
});

it('reports nothing when no class was added since my last sync', async () => {
  await add('before', 1700000000, '2026-11-20').run();
  expect((await cw()).addedAirFrom).toBe(0);
});

it('reports the oldest air time among classes added since my last sync', async () => {
  await add('recent', 1796365800, '2026-12-05').run();   // aired Dec 4: an ordinary sync finds it
  expect((await cw()).addedAirFrom).toBe(1796365800);
  await add('old', 1722229200, '2026-12-05').run();      // aired July 2024: needs a full sync
  expect((await cw()).addedAirFrom).toBe(1722229200);
});
