import { describe, it, expect, beforeAll } from 'vitest';
import { env } from 'cloudflare:workers';
import { rpzApi, nextGroupRide, type RpzEnv } from '../../src/rpz/api';
import { signSession } from '../../src/rpz/session';
import { seed, ME, BUDDY, HIDDEN } from './fixture';
// Verified by sync (Dec 9): Rides Sync sends the Peloton account it read (id + username) with the rides.
const e = env as unknown as RpzEnv;
const app = rpzApi(async () => { throw new Error('SIGNIN_EXPIRED'); });
const PID = 'a'.repeat(32), OTHER_PID = 'b'.repeat(32);
const HEADER = 'Workout Timestamp,Live/On-Demand,Instructor Name,Length (minutes),Fitness Discipline,Type,Title,Class Timestamp,Total Output';
const CSV = [HEADER,
  '2026-11-10 06:00 (-06),On Demand,Charlotte Weidenbach,30,Cycling,,30 min Power Zone Ride,2024-02-16 08:00 (-06),300'].join('\n');

type Res = { ok: boolean; error?: string; data?: any; d1?: { trips: number; read: number; written: number } };
async function post(riderId: string, body: Record<string, unknown>, db = e.RPZ_DB): Promise<{ status: number; json: Res }> {
  const token = await signSession({ provider: 'google', subject: riderId.split(':')[1], name: 'x', riderId }, e.SESSION_SECRET);
  const res = await app.request('/', { method: 'POST', body: JSON.stringify({ token, ...body }),
    headers: { 'Content-Type': 'application/json' } }, { ...e, RPZ_DB: db });
  return { status: res.status, json: await res.json() as Res };
}
const sync = (riderId: string, extra: Record<string, unknown> = {}) => post(riderId, { action: 'sync', csvText: CSV, ...extra });
const row = (id: string) => e.RPZ_DB.prepare('select peloton_username u, peloton_user_id pid, verified_on v, last_sync_on s from riders where rider_id = ?')
  .bind(id).first<{ u: string; pid: string | null; v: string | null; s: string | null }>();

beforeAll(async () => { await seed(e.RPZ_DB); });

describe('verify by sync', () => {
  it('refuses a damaged Peloton account before any database work', async () => {
    let trips = 0;
    const db = new Proxy(e.RPZ_DB, { get(t, k) {
      if (k === 'batch' || k === 'prepare') trips++;
      const v = Reflect.get(t, k); return typeof v === 'function' ? v.bind(t) : v; } });
    for (const bad of [{ pelotonUserId: 'xyz', pelotonUsername: 'spinzalot' }, { pelotonUserId: PID }, { pelotonUsername: 'spinzalot' },
                       { pelotonUserId: PID, pelotonUsername: 'bad name!' }]) {
      expect((await post(ME, { action: 'sync', csvText: CSV, ...bad }, db as D1Database)).status).toBe(400);
    }
    expect(trips).toBe(0);
  });

  it('a workouts file verifies nothing', async () => {
    const r = await sync(ME);
    expect(r.json.ok).toBe(true);
    expect(r.json.data.me.rider).toMatchObject({ verified: false, verifiedOn: '', pelotonUserId: '' });
    expect((await row(ME))!.pid).toBeNull();
  });

  it("refuses another Peloton account's rides for an unverified rider, writing nothing", async () => {
    const before = await row(ME);
    const r = await sync(ME, { pelotonUserId: PID, pelotonUsername: 'SomeoneElse' });
    expect(r.json).toMatchObject({ ok: false });
    expect(r.json.error).toMatch(/from Peloton account SomeoneElse.*signed in here as spinzalot/);
    expect(await row(ME)).toEqual(before);
  });

  it('the first matching sync stores the Peloton id and date, and takes Peloton\'s casing', async () => {
    const r = await sync(ME, { pelotonUserId: PID, pelotonUsername: 'SpinZalot' });
    expect(r.json.ok).toBe(true);
    expect(r.json.data.verify).toMatchObject({ status: 'new' });
    expect(r.json.data.me.rider).toMatchObject({ verified: true, pelotonUsername: 'SpinZalot', pelotonUserId: PID });
    expect(r.json.data.report).toMatch(/^SpinZalot: .*\n[\s\S]*Synced from Peloton account SpinZalot/);
    const x = (await row(ME))!;
    expect(x).toMatchObject({ u: 'SpinZalot', pid: PID });
    expect(x.v).toMatch(/^2\d{3}-/);
    // A later sync keeps the first verified date.
    await sync(ME, { pelotonUserId: PID, pelotonUsername: 'SpinZalot' });
    expect((await row(ME))!.v).toBe(x.v);
  });

  it('one Peloton id, one account: a newer sync takes it, and the other account loses its id and check', async () => {
    // Two accounts with the same Peloton name (say one signed in with Google, one with Discord, before linking).
    const A = 'google:444', B = 'discord:555', TWIN = 'e'.repeat(32);
    await e.RPZ_DB.prepare(`insert into riders (rider_id,email,peloton_username,discord_name,buddy_opt_in,status,visibility,challenge_view)
      values (?,'','Twin','',0,'Active','Nobody',''),(?,'','twin','',0,'Active','Nobody','')`).bind(A, B).run();
    expect((await sync(A, { pelotonUserId: TWIN, pelotonUsername: 'Twin' })).json.data.verify.status).toBe('new');
    const r = await sync(B, { pelotonUserId: TWIN, pelotonUsername: 'Twin' });
    expect(r.json.ok).toBe(true);
    expect(r.json.data.me.rider).toMatchObject({ verified: true, pelotonUserId: TWIN, pelotonUsername: 'Twin' });
    expect(r.json.data.verify.notice).toMatch(/Another RPZ Challenges account had synced from this Peloton account before.*link them/);
    expect(await row(B)).toMatchObject({ pid: TWIN });
    expect(await row(A)).toMatchObject({ u: 'Twin', pid: null, v: null });   // keeps its name and rides, loses the check
    // A forged sync can't lock the real rider out: the next sync from the real account takes it back.
    expect((await sync(A, { pelotonUserId: TWIN, pelotonUsername: 'Twin' })).json.data.verify.status).toBe('new');
    expect(await row(A)).toMatchObject({ pid: TWIN });
    expect(await row(B)).toMatchObject({ pid: null, v: null });
  });

  it('a verified rider is checked by Peloton id, not name', async () => {
    const r = await sync(ME, { pelotonUserId: OTHER_PID, pelotonUsername: 'SpinZalot' });
    expect(r.json.ok).toBe(false);
    expect(r.json.error).toMatch(/not the Peloton account SpinZalot syncs from\. Nothing was synced\./);
  });

  it('keeps the old name when another account holds the new one', async () => {
    const r = await sync(ME, { pelotonUserId: PID, pelotonUsername: 'hermit' });
    expect(r.json.ok).toBe(true);
    expect(r.json.data.verify).toMatchObject({ status: 'kept' });
    expect(r.json.data.verify.notice).toMatch(/another RPZ Challenges account uses that name, so you're still SpinZalot/);
    expect((await row(ME))!.u).toBe('SpinZalot');
  });

  it('the same Peloton id with a new username is a rename', async () => {
    const r = await sync(ME, { pelotonUserId: PID, pelotonUsername: 'SpinRenamed' });
    expect(r.json.ok).toBe(true);
    expect(r.json.data.verify).toMatchObject({ status: 'renamed' });
    expect(r.json.data.me.rider.pelotonUsername).toBe('SpinRenamed');
    expect(await row(ME)).toMatchObject({ u: 'SpinRenamed', pid: PID });
  });

  it('rows read and written: a Rides Sync sync costs two index seeks (about 3 rows) more than a file', async () => {
    const file = await sync(ME), rs = await sync(ME, { pelotonUserId: PID, pelotonUsername: 'SpinRenamed' });
    console.log(`sync d1 — workouts file: ${JSON.stringify(file.json.d1)}; Rides Sync (verified): ${JSON.stringify(rs.json.d1)}`);
    expect(rs.json.d1!.trips).toBe(file.json.d1!.trips);
    expect(rs.json.d1!.read - file.json.d1!.read).toBeLessThanOrEqual(3);   // fixture: 50 vs 53
    expect(rs.json.d1!.written).toBe(file.json.d1!.written);
  });
});

describe('verified flags on lists of riders', () => {
  it('friends, friend search, buddies and the group ride mark verified riders', async () => {
    const friends = await post(BUDDY, { action: 'me' });
    expect(friends.json.data.friends).toEqual([expect.objectContaining({ username: 'SpinRenamed', verified: true })]);

    const search = await post(HIDDEN, { action: 'friendSearch', q: 'spin' });
    expect(search.json.data).toEqual({ results: ['SpinRenamed'], verified: ['SpinRenamed'] });
    const search2 = await post(HIDDEN, { action: 'friendSearch', q: 'thefinder' });   // exact name: anyone
    expect(search2.json.data).toEqual({ results: ['TheFinder'], verified: [] });

    const buddies = await post(BUDDY, { action: 'buddies', challengeId: 'CW-PZ' });
    expect(buddies.json.data.riders).toEqual([expect.objectContaining({ username: 'SpinRenamed', verified: true })]);
    const buddies2 = await post(ME, { action: 'buddies', challengeId: 'CW-PZ' });
    expect(buddies2.json.data.riders).toEqual([expect.objectContaining({ username: 'TheFinder', verified: false })]);

    const ride = nextGroupRide('sat', Math.floor(Date.now() / 1000));
    expect((await post(ME, { action: 'groupRsvp', key: 'sat', eventId: ride.id, status: 'in' })).json.ok).toBe(true);
    expect((await post(BUDDY, { action: 'groupRsvp', key: 'sat', eventId: ride.id, status: 'maybe' })).json.ok).toBe(true);
    const g = await post(HIDDEN, { action: 'groupRide', key: 'sat' });
    expect(g.json.data.rsvps).toEqual([
      { name: 'SpinRenamed', status: 'in', verified: true }, { name: 'TheFinder', status: 'maybe', verified: false }]);
  });
});
