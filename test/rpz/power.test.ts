import { describe, it, expect, beforeAll } from 'vitest';
import { env } from 'cloudflare:workers';
import { apiMe, type RpzEnv } from '../../src/rpz/api';
import { setPowerSave, savePower, powerTraceJson, cleanTraces } from '../../src/rpz/power';
const powerTrace = async (db: D1Database, r: string, w: string) => JSON.parse(await powerTraceJson(db, r, w));
import { rpzApi } from '../../src/rpz/api';
import { seed, ME, BUDDY } from './fixture';

const e = env as unknown as RpzEnv;
const user = { sub: '111', email: 'me@example.com', name: 'Jim' };
const hex = (n: number) => n.toString(16).padStart(32, '0');
const T0 = 1_794_000_000;
const trace = (n: number, over: Record<string, unknown> = {}) =>
  ({ w: hex(n), c: hex(1000 + n), at: T0 + n * 86400, ftp: 250, s: 5, p: [100, 150, 200], h: [120, 130, 140], r: [80, 85, 90],
     t: `Class ${n}`, m: 45, ...over });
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
    expect(me.rider!.powerRides[0]).toEqual({ w: hex(6), c: hex(1006), at: T0 + 6 * 86400, t: 'Class 6', m: 45 });
  });

  it('saving a ride again replaces it rather than adding a copy', async () => {
    await savePower(e.RPZ_DB, ME, [trace(6, { ftp: 260 })]);
    expect(await count()).toBe(5);
    expect((await powerTrace(e.RPZ_DB, ME, hex(6))).ftp).toBe(260);
  });

  it('returns a ride as stored (readings every 5 s) for the browser to expand', async () => {
    const t = await powerTrace(e.RPZ_DB, ME, hex(5));
    expect(t).toEqual({ workoutId: hex(5), classId: hex(1005), at: T0 + 5 * 86400, ftp: 250, source: 'peloton', step: 5,
      watts: [100, 150, 200], heartrate: [120, 130, 140], cadences: [80, 85, 90] });
  });

  it('sends a saved ride through the API as stored, spliced into the usual reply', async () => {
    const app = rpzApi(async (t: unknown) => { if (t !== 'good') throw new Error('SIGNIN_EXPIRED'); return user; });
    const r = await app.request('/', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://spinzalot.github.io' },
      body: JSON.stringify({ token: 'good', action: 'powerTrace', workoutId: hex(5) }) }, e);
    expect(r.headers.get('Content-Type')).toContain('application/json');
    expect(r.headers.get('Cache-Control')).toBe('no-store');
    const j = await r.json() as { ok: boolean; data: { step: number; watts: number[] } };
    expect(j.ok).toBe(true);
    expect(j.data).toMatchObject({ step: 5, watts: [100, 150, 200] });
    const bad = await app.request('/', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'good', action: 'powerTrace', workoutId: hex(1) }) }, e);   // dropped earlier (only 5 kept)
    expect(await bad.json()).toMatchObject({ ok: false, error: expect.stringMatching(/isn't saved/) });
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
    const odd = cleanTraces([trace(1, { t: 'A\n' + 'x'.repeat(300), m: 999 })], now)[0];
    expect([odd.title.length, odd.title.slice(0, 3), odd.length_min]).toEqual([200, 'A x', 240]);
    expect(cleanTraces([trace(1, { t: undefined, m: undefined })], now)[0]).toMatchObject({ title: '', length_min: 0 });
  });

  it('tells Rides Sync (from Peloton\'s site) yes or no for a username, and nothing else', async () => {
    const ask = async (u: string) => {
      const r = await rpzApi().request('/power-on?u=' + encodeURIComponent(u), { headers: { Origin: 'https://members.onepeloton.com' } }, e);
      expect(r.headers.get('Access-Control-Allow-Origin')).toBe('https://members.onepeloton.com');
      return r.json();
    };
    expect(await ask('SpinZalot')).toEqual({ on: true, fresh: false });   // ME (spinzalot): on, rides saved; any letter case
    expect(await ask('TheFinder')).toEqual({ on: false });
    expect(await ask('nobody-here')).toEqual({ on: false });
    expect(await ask('bad name!')).toEqual({ on: false });
  });

  it('with the Peloton user id (Rides Sync v7+), the account synced from it answers, whatever the name', async () => {
    const PID = 'c'.repeat(32), OTHER = 'd'.repeat(32);
    const ask = async (u: string, pid: string) =>
      (await rpzApi().request('/power-on?u=' + encodeURIComponent(u) + '&pid=' + pid, {}, e)).json();
    expect(await ask('spinzalot', PID)).toEqual({ on: true, fresh: false });   // not synced yet: the name decides
    await e.RPZ_DB.prepare('update riders set peloton_user_id = ? where rider_id = ?').bind(PID, ME).run();
    try {
      expect(await ask('RenamedOnPeloton', PID)).toEqual({ on: true, fresh: false });   // the id wins over a new name
      expect(await ask('TheFinder', PID)).toEqual({ on: true, fresh: false });
      // My name from another Peloton account: my account is synced from PID, so it doesn't answer for OTHER.
      expect(await ask('spinzalot', OTHER)).toEqual({ on: false });
      expect(await ask('spinzalot', 'not-hex')).toEqual({ on: true, fresh: false });   // a bad id is ignored: name
      expect(await ask('bad name!', PID)).toEqual({ on: true, fresh: false });
    } finally {
      await e.RPZ_DB.prepare('update riders set peloton_user_id = null where rider_id = ?').bind(ME).run();
    }
  });

  it('turning saving off deletes every saved ride at once; on again is fresh', async () => {
    await setPowerSave(e.RPZ_DB, ME, false);
    expect(await count()).toBe(0);
    expect((await apiMe(e.RPZ_DB, ME, user)).rider).toMatchObject({ powerSave: false, powerRides: [] });
    await expect(savePower(e.RPZ_DB, ME, [trace(9)])).rejects.toThrow(/off/);
    await setPowerSave(e.RPZ_DB, ME, true);
    const r = await rpzApi().request('/power-on?u=spinzalot', {}, e);
    expect(await r.json()).toEqual({ on: true, fresh: true });   // nothing saved: the bookmark sends the newest 5 again
  });
});
