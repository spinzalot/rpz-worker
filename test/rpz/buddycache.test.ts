import { describe, it, expect, beforeAll } from 'vitest';
import { env } from 'cloudflare:workers';
import { apiBuddies, clearBuddiesShared, type RpzEnv } from '../../src/rpz/api';
import { seed, ME, BUDDY } from './fixture';

const e = env as unknown as RpzEnv;
const KEY = '1708088400|30|30 min power zone ride';   // a1 and a2, twins
const ride = (who: string, at: number) => e.RPZ_DB.prepare('insert into completions (rider_id,ridden_at,class_key,source) values (?,?,?,?)')
  .bind(who, at, KEY, 'sync').run();
const a2 = async () => (await apiBuddies(e.RPZ_DB, ME, 'CW-PZ', [], true)).classes.find((c) => c.id === 'a2');

beforeAll(async () => { await seed(e.RPZ_DB); await clearBuddiesShared(['CW-PZ', 'P29']); });

describe('buddies cache', () => {
  it('keeps everyone else\'s rides for a few minutes, but never my own', async () => {
    expect((await a2())!.buddies).toEqual(['TheFinder']);
    await ride(BUDDY, 1760000001); await ride(BUDDY, 1760000002);   // TheFinder now has both twins done
    expect((await a2())!.buddies).toEqual(['TheFinder']);           // cached: a buddy's new rides can lag
    await clearBuddiesShared(['CW-PZ']);
    expect((await a2())!.buddies).toEqual([]);                      // after the cache expires
    await ride(ME, 1760000003);                                     // my second ride of the twins
    expect(await a2()).toBeUndefined();                             // mine show at once, cache or not
  });

  it('applies a rider\'s privacy change at once, even from the cache', async () => {
    await clearBuddiesShared(['P29']);
    const finder = async () => (await apiBuddies(e.RPZ_DB, ME, 'P29', [], true)).riders.map((r) => r.username);
    expect(await finder()).toContain('TheFinder');
    await e.RPZ_DB.prepare("update riders set visibility = 'Nobody' where rider_id = ?").bind(BUDDY).run();
    expect(await finder()).not.toContain('TheFinder');
  });
});
