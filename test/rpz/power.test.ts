import { describe, it, expect, beforeAll } from 'vitest';
import { env } from 'cloudflare:workers';
import { apiMe, type RpzEnv } from '../../src/rpz/api';
import { setPowerSave, savePower, powerTrace, cleanTraces } from '../../src/rpz/power';
import { rpzApi } from '../../src/rpz/api';
import { seed, ME, BUDDY } from './fixture';

const e = env as unknown as RpzEnv;
const user = { sub: '111', email: 'me@example.com', name: 'Jim' };
const hex = (n: number) => n.toString(16).padStart(32, '0');
const T0 = 1_794_000_000;
const trace = (n: number, over: Record<string, unknown> = {}) =>
  ({ w: hex(n), c: hex(1000 + n), at: T0 + n * 86400, ftp: 250, s: 5, p: [100, 150, 200], h: [120, 130, 140], r: [80, 85, 90], ...over });
const count = async (rider = ME) =>
  Number((await e.RPZ_DB.prepare('select count(*) as n from power_traces where rider_id = ?').bind(rider).first<{ n: number }>())!.n);

beforeAll(() => seed(e.RPZ_DB));

describe('saved Peloton power', () => {
  it('is off by default, with nothing saved', async () => {
    const me = await apiMe(e.RPZ_DB, ME, user);
    expect(me.rider).toMatchObject({ powerSave: false, powerRides: [] });
  });

  it('refuses rides while saving is off', async () => {
    await expect(savePower(e.RPZ_DB, ME, [trace(1)])).rejects.toThrow(/Turn it on in Settings/);
    expect(await count()).toBe(0);
  });

  it('saves rides once on, keeps only the newest 5, and skips rides with no power', async () => {
    await setPowerSave(e.RPZ_DB, ME, true);
    await savePower(e.RPZ_DB, ME, [1, 2, 3].map((n) => trace(n)));
    const r = await savePower(e.RPZ_DB, ME, [trace(4), trace(5), trace(6), trace(7, { p: [0, 0, 0] })]);
    expect(r.saved.map((s) => s.w)).toEqual([6, 5, 4, 3, 2].map(hex));   // newest first; ride 1 dropped, ride 7 had no power
    expect(await count()).toBe(5);
    const me = await apiMe(e.RPZ_DB, ME, user);
    expect(me.rider!.powerSave).toBe(true);
    expect(me.rider!.powerRides[0]).toEqual({ w: hex(6), c: hex(1006), at: T0 + 6 * 86400 });
  });

  it('saving a ride again replaces it rather than adding a copy', async () => {
    await savePower(e.RPZ_DB, ME, [trace(6, { ftp: 260 })]);
    expect(await count()).toBe(5);
    expect((await powerTrace(e.RPZ_DB, ME, hex(6))).ftp).toBe(260);
  });

  it('returns a ride one value per second, like a Strava ride', async () => {
    const t = await powerTrace(e.RPZ_DB, ME, hex(5));
    expect(t).toMatchObject({ workoutId: hex(5), classId: hex(1005), at: T0 + 5 * 86400, ftp: 250, source: 'peloton' });
    expect(t.watts).toHaveLength(15);
    expect(t.watts.slice(0, 6)).toEqual([100, 100, 100, 100, 100, 150]);
    expect(t.heartrate[14]).toBe(140);
    expect(t.cadences[10]).toBe(90);
  });

  it('only ever returns the rider\'s own rides', async () => {
    await expect(powerTrace(e.RPZ_DB, BUDDY, hex(5))).rejects.toThrow(/isn't saved/);
  });

  it('rejects damaged data', () => {
    const now = T0 + 30 * 86400;
    expect(() => cleanTraces('nope', now)).toThrow(/damaged/);
    expect(() => cleanTraces([trace(1, { w: 'not-an-id' })], now)).toThrow(/damaged/);
    expect(() => cleanTraces([trace(1, { at: 5 })], now)).toThrow(/damaged/);
    expect(() => cleanTraces([trace(1, { p: new Array(4000).fill(1) })], now)).toThrow(/damaged/);
    expect(cleanTraces([trace(1, { p: [-5, 99999, 'x'] })], now)[0].watts).toBe('[0,3000,0]');
  });

  it('tells Rides Sync (from Peloton\'s site) yes or no for a username, and nothing else', async () => {
    const ask = async (u: string) => {
      const r = await rpzApi().request('/power-on?u=' + encodeURIComponent(u), { headers: { Origin: 'https://members.onepeloton.com' } }, e);
      expect(r.headers.get('Access-Control-Allow-Origin')).toBe('https://members.onepeloton.com');
      return r.json();
    };
    expect(await ask('SpinZalot')).toEqual({ on: true });     // ME (spinzalot) has it on at this point; any letter case
    expect(await ask('TheFinder')).toEqual({ on: false });
    expect(await ask('nobody-here')).toEqual({ on: false });
    expect(await ask('bad name!')).toEqual({ on: false });
  });

  it('turning saving off deletes every saved ride at once', async () => {
    await setPowerSave(e.RPZ_DB, ME, false);
    expect(await count()).toBe(0);
    expect((await apiMe(e.RPZ_DB, ME, user)).rider).toMatchObject({ powerSave: false, powerRides: [] });
    await expect(savePower(e.RPZ_DB, ME, [trace(9)])).rejects.toThrow(/off/);
  });
});
