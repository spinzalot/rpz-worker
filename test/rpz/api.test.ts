import { describe, it, expect, beforeAll } from 'vitest';
import { env } from 'cloudflare:workers';
import { apiMe, apiProgress, apiBuddies, apiBoot, apiSync, rpzApi, type RpzEnv } from '../../src/rpz/api';
import { seed, ME } from './fixture';

const e = env as unknown as RpzEnv;

/** Wraps the D1 binding to count round trips (each batch or single statement run is one). */
function counting(db: D1Database) {
  let trips = 0;
  const wrapped = new Proxy(db, {
    get(target, prop) {
      if (prop === 'batch') return (s: D1PreparedStatement[]) => { trips++; return target.batch(s); };
      const v = Reflect.get(target, prop);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
  return { db: wrapped as D1Database, trips: () => trips };
}

const user = { sub: '111', email: 'me@example.com', name: 'Jim' };
const fakeVerify = async (token: unknown) => {
  if (token !== 'good') throw new Error('SIGNIN_EXPIRED');
  return user;
};

beforeAll(async () => { await seed(e.RPZ_DB); });

describe('me', () => {
  it('returns profile, friends, challenges and grid order in one round trip', async () => {
    const c = counting(e.RPZ_DB);
    const me = await apiMe(c.db, ME, user);
    expect(c.trips()).toBe(1);
    expect(me.rider).toMatchObject({ pelotonUsername: 'spinzalot', visibility: 'Everyone', lastRideAt: 1794000000 });
    expect(me.friends).toEqual([{ username: 'TheFinder', verified: false, sharing: true }]);
    const p29 = me.challenges.find((x) => x.id === 'P29')!;
    expect(p29.week1).toBe('2026-11-09');
    expect(me.challenges.find((x) => x.id === 'OLD')!.hidden).toBe(false);   // hidden by default, shown by +OLD
    expect(me.typeOrder).toEqual(['PZR', 'PZE', 'PZ']);
  });

  it('a new visitor gets no rider and no friends', async () => {
    const me = await apiMe(e.RPZ_DB, 'google:999', { sub: '999', email: 'x@example.com', name: '' });
    expect(me.rider).toBeNull();
    expect(me.friends).toEqual([]);
  });
});

describe('progress', () => {
  it('credits twin classes one per ride, counts manual marks, hides retired and Other', async () => {
    const c = counting(e.RPZ_DB);
    const p = await apiProgress(c.db, ME, 'CW-PZ', false, true);
    expect(c.trips()).toBe(1);
    expect(p.total).toBe(3);
    expect(p.done).toBe(2);
    const byId = Object.fromEntries(p.classes.map((x) => [x.id, x]));
    expect(byId.a1.done).toBe(true);
    expect(byId.a2.done).toBe(false);
    expect(byId.b1).toMatchObject({ done: true, manual: true });
    expect(byId.x1).toBeUndefined();
    // Twins share their rides, so the count is ambiguous; an ordinary class's count isn't.
    expect(byId.a1).toMatchObject({ rides: 1, ambiguous: true });
    expect(byId.a2).toMatchObject({ rides: 1, ambiguous: true });
    expect(byId.b1).toMatchObject({ rides: 0, ambiguous: false });
  });

  it('counts every ride of a class, in or out of the window', async () => {
    const p = await apiProgress(e.RPZ_DB, ME, 'P29', false, true);
    expect(p.classes.find((x) => x.id === 'p1')).toMatchObject({ rides: 1, ambiguous: false });
    expect(p.classes.find((x) => x.id === 'p2')).toMatchObject({ rides: 1, times: [1761000000] });   // outside the window still counts
    expect(p.classes.find((x) => x.id === 'p1')).toMatchObject({ times: [1794000000] });
  });

  it('shows retired classes only when done and asked for', async () => {
    const p = await apiProgress(e.RPZ_DB, ME, 'CW-PZ', true, true);
    expect(p.total).toBe(4);
    expect(p.done).toBe(3);
  });

  it('can leave out program classes', async () => {
    const p = await apiProgress(e.RPZ_DB, ME, 'CW-PZ', false, false);
    expect(p.total).toBe(1);
  });

  it('only counts rides inside a program\'s count window', async () => {
    const p = await apiProgress(e.RPZ_DB, ME, 'P29', false, true);
    expect(p.total).toBe(2);
    expect(p.done).toBe(1);
    expect(p.classes.find((x) => x.id === 'p1')).toMatchObject({ done: true, week: 1, slot: 'Mon', rodeAt: 1794000000 });
  });

  it('shows a ride from outside the window without counting it', async () => {
    const p = await apiProgress(e.RPZ_DB, ME, 'P29', false, true);
    expect(p.classes.find((x) => x.id === 'p2')).toMatchObject({ done: false, rodeAt: 0, otherAt: 1761000000 });
    expect(p.classes.find((x) => x.id === 'p1')).toMatchObject({ otherAt: 0 });
    expect(p).toMatchObject({ other: 1, window: { from: '2026-11-02', to: '2026-12-27' } });
  });
});

describe('the route', () => {
  const app = rpzApi(fakeVerify);
  const post = (body: unknown, db = e.RPZ_DB) =>
    app.request('/', { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Origin: 'https://spinzalot.github.io' } },
      { ...e, RPZ_DB: db });

  it('rejects bad input with 400 and no database work', async () => {
    const c = counting(e.RPZ_DB);
    expect((await post({ token: 'good', action: 'drop tables' }, c.db)).status).toBe(400);
    expect((await post({ token: 'good', action: 'progress', challengeId: "x'; --" }, c.db)).status).toBe(400);
    expect(c.trips()).toBe(0);
  });

  it('turns an expired sign-in into SIGNIN_EXPIRED for the page', async () => {
    const res = await (await post({ token: 'bad', action: 'me' })).json() as { ok: boolean; error: string };
    expect(res).toMatchObject({ ok: false, error: 'SIGNIN_EXPIRED' });
  });

  it('answers the page in the Apps Script shape, with CORS for the allowed origin', async () => {
    const res = await post({ token: 'good', action: 'progress', challengeId: 'CW-PZ' });
    expect(res.headers.get('access-control-allow-origin')).toBe('https://spinzalot.github.io');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json() as { ok: boolean; data: { total: number }; ms: number };
    expect(body.ok).toBe(true);
    expect(body.data.total).toBe(3);   // includeRetired defaults off, like the Apps Script version
    expect(typeof body.ms).toBe('number');
  });

  it('is off when the flag is off', async () => {
    const res = await app.request('/', { method: 'POST', body: '{}' }, { ...e, RPZ_ENABLED: 'false' });
    expect(res.status).toBe(404);
  });
});

describe('buddies', () => {
  it('lists my remaining classes with riders who share with me and still need them', async () => {
    const c = counting(e.RPZ_DB);
    const b = await apiBuddies(c.db, ME, 'CW-PZ', [], true);
    expect(c.trips()).toBe(1);
    expect(b.visibility).toBe('Everyone');
    // Hermit shares with nobody; TheFinder is Friends-only and has me on their list.
    expect(b.riders).toEqual([{ username: 'TheFinder', discord: '', friend: true, verified: false }]);
    // Done: a1 (one ride of the twin key), b1 (manual). Retired r1 and Other x1 never appear.
    expect(b.classes.map((x) => x.id)).toEqual(['a2']);
    expect(b.classes[0].buddies).toEqual(['TheFinder']);
  });

  it('keeps only classes every selected rider still needs', async () => {
    const b = await apiBuddies(e.RPZ_DB, ME, 'CW-PZ', ['Hermit'], true);
    expect(b.classes).toEqual([]);   // Hermit isn't visible, so no class has them as a buddy
  });
});

describe('boot', () => {
  it('returns profile, progress and buddies in one round trip for the remembered challenge', async () => {
    const c = counting(e.RPZ_DB);
    const b = await apiBoot(c.db, ME, user, 'P29');
    expect(c.trips()).toBe(1);
    expect(b).toMatchObject({ challengeId: 'P29' });
    expect((b as { progress: { total: number } }).progress.total).toBe(2);
  });

  it('falls back to the first shown challenge when the remembered one is gone', async () => {
    const c = counting(e.RPZ_DB);
    const b = await apiBoot(c.db, ME, user, 'GONE');
    expect(c.trips()).toBe(2);
    expect(b).toMatchObject({ challengeId: 'CW-PZ' });
  });

  it('a new visitor gets just the profile', async () => {
    const b = await apiBoot(e.RPZ_DB, 'google:999', { sub: '999', email: '', name: '' }, 'CW-PZ');
    expect(Object.keys(b)).toEqual(['me']);
  });
});

describe('sync', () => {
  const HEADER = 'Workout Timestamp,Live/On-Demand,Instructor Name,Length (minutes),Fitness Discipline,Type,Title,Class Timestamp,Total Output';
  // a2 is the second twin of key 1708088400|30 (a1 already has my one ride); p2 rides inside P29's window.
  const file = [HEADER,
    '2026-11-10 06:00 (-06),On Demand,Charlotte Weidenbach,30,Cycling,,30 min Power Zone Ride,2024-02-16 08:00 (-06),300',
    '2026-11-12 06:00 (-06),On Demand,Denis Morton,60,Cycling,,60 min Power Zone Ride,2025-06-16 13:53 (-05),500',
    '2026-11-13 06:00 (-06),On Demand,Ben Alldis,30,Cycling,,30 min Pop Ride,2025-01-01 08:00 (-06),200',
  ].join('\n');

  it('stores new rides, reports newly done classes, and returns the fresh profile in two round trips', async () => {
    const c = counting(e.RPZ_DB);
    const r = await apiSync(c.db, ME, user, file);
    expect(c.trips()).toBe(2);
    expect(r.report).toMatch(/3 cycling rides in file, 2 matched.*, 2 new\./);
    expect(r.newly).toEqual(expect.arrayContaining([
      { id: 'CW-PZ', challenge: "Charlotte's PZ Cleaners", titles: ['30 min Power Zone Ride'] },
      { id: 'P29', challenge: 'Program 29', titles: ['60 min Power Zone Ride'] },
    ]));
    expect(r.me.rider!.lastRideAt).toBe(1794484800);   // Nov 12, the newest ride in the file
    expect(r.me.rider!.lastSync).not.toBe('2026-11-20T12:00:00.000Z');
  });

  it('adds nothing when the same file is synced again', async () => {
    const r = await apiSync(e.RPZ_DB, ME, user, file);
    expect(r.report).toMatch(/, 0 new\./);
    expect(r.newly).toEqual([]);
  });

  it('rejects an empty file before reading anything', async () => {
    const c = counting(e.RPZ_DB);
    await expect(apiSync(c.db, ME, user, 'x')).rejects.toThrow(/looks empty/);
    expect(c.trips()).toBe(0);
  });
});
