import { describe, it, expect, beforeAll } from 'vitest';
import { env } from 'cloudflare:workers';
import { stravaConnect, stravaDisconnect, stravaPower, stravaRecent, stravaActivity, stravaLinkQuery, type StravaLink } from '../../src/rpz/strava';
import { apiMe, apiRecentRides, type RpzEnv } from '../../src/rpz/api';
import { seed, ME } from './fixture';

const e = env as unknown as RpzEnv;
const senv = { STRAVA_CLIENT_ID: '298650', STRAVA_CLIENT_SECRET: 'test-secret' };
const user = { sub: '111', email: 'me@example.com', name: 'Jim' };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
const link = async () => {
  const c = stravaLinkQuery(ME).compile();
  return (await e.RPZ_DB.prepare(c.sql).bind(...(c.parameters as unknown[])).first<StravaLink>()) ?? undefined;
};

beforeAll(() => seed(e.RPZ_DB));

describe('strava', () => {
  it('connects, storing the sign-in and FTP, and shows as connected', async () => {
    const calls: string[] = [];
    const fake = (async (url: string, init?: RequestInit) => {
      calls.push(url);
      if (url.endsWith('/oauth/token')) {
        expect(String(init!.body)).toContain('client_secret=test-secret');
        return json({ access_token: 'A1', refresh_token: 'R1', expires_at: 9e9, athlete: { id: 7, firstname: 'Jim', lastname: 'S' } });
      }
      return json({ ftp: 250 });
    }) as unknown as typeof fetch;
    await stravaConnect(e.RPZ_DB, senv, ME, 'abcdef123456', fake);
    expect(calls).toHaveLength(2);
    expect((await apiMe(e.RPZ_DB, ME, user)).rider!.strava).toEqual({ connected: true, name: 'Jim S', ftp: 250 });
  });

  it('a refused connect or refresh never shows Strava\'s message or a number', async () => {
    const refuse = (async () => json({ message: 'Bad Request', errors: [{ resource: 'Application', field: 'limit', code: 'exceeded 999 athletes' }] }, 403)) as unknown as typeof fetch;
    const err = await stravaConnect(e.RPZ_DB, senv, ME, 'abcdef123456', refuse).then(() => new Error('connected'), (x: Error) => x);
    expect(err.message).toBe("Strava couldn't connect right now. Try again later.");
    const expired = { ...(await link())!, expires_at: 0 };
    const err2 = await stravaPower(e.RPZ_DB, senv, expired, 1_763_000_000, 45, refuse).then(() => new Error('drawn'), (x: Error) => x);
    expect(err2.message).toMatch(/^Strava couldn't sign you in right now/);
    for (const m of [err.message, err2.message]) expect(m).not.toMatch(/\d|Bad Request|limit/i);
    expect((await link())!.access).toBe('A1');   // the stored sign-in is untouched
  });

  it('refreshes an expiring sign-in, then returns power on a 1-second grid', async () => {
    await e.RPZ_DB.prepare('update strava_links set expires_at = 0 where rider_id = ?').bind(ME).run();
    const rodeAt = 1_763_000_000;
    const fake = (async (url: string) => {
      if (url.endsWith('/oauth/token')) return json({ access_token: 'A2', refresh_token: 'R2', expires_at: 9e9 });
      if (url.includes('/athlete/activities')) return json([
        { id: 1, name: 'Far', start_date: new Date((rodeAt + 1500) * 1000).toISOString() },
        { id: 2, name: 'Near', start_date: new Date((rodeAt + 30) * 1000).toISOString(), average_watts: 201.4, average_cadence: 85, has_heartrate: false },
      ]);
      expect(url).toContain('/activities/2/streams');
      return json({ time: { data: [0, 1, 3] }, watts: { data: [100, 110, 130] }, heartrate: { data: [120, 122, 130] }, cadence: { data: [80, 0, 92] } });
    }) as unknown as typeof fetch;
    const p = await stravaPower(e.RPZ_DB, senv, await link(), rodeAt, 0, fake);
    expect(p).toMatchObject({ name: 'Near', avgWatts: 201, cadence: 85, hr: 0, ftp: 250, watts: [100, 110, 110, 130] });
    expect(p).toMatchObject({ heartrate: [120, 122, 122, 130], cadences: [80, 0, 0, 92] });
    expect((await link())!.access).toBe('A2');
  });

  it('explains a missing activity and a removed sign-in', async () => {
    await expect(stravaPower(e.RPZ_DB, senv, await link(), 1_763_000_000, 45, (async () => json([])) as unknown as typeof fetch))
      .rejects.toThrow(/No Strava activity/);
    await expect(stravaPower(e.RPZ_DB, senv, await link(), 1_763_000_000, 45, (async () => json({}, 401)) as unknown as typeof fetch))
      .rejects.toThrow(/Connect Strava again/);
    await expect(stravaPower(e.RPZ_DB, senv, undefined, 1, 45)).rejects.toThrow(/Connect Strava first/);
  });

  it('lists recent rides and matches them to synced classes', async () => {
    const t = 1_794_000_000;   // P29's p1 ride in the fixture
    const fake = (async (url: string) => {
      expect(url).toContain('/athlete/activities?per_page=10&page=2');
      return json([
        { id: 11, name: '45 min PZ Ride', start_date: new Date((t + 120) * 1000).toISOString(), elapsed_time: 2700, sport_type: 'VirtualRide', device_watts: true, has_heartrate: true },
        { id: 12, name: 'Afternoon Walk', start_date: new Date((t - 86400) * 1000).toISOString(), elapsed_time: 2000, sport_type: 'Walk' },
      ]);
    }) as unknown as typeof fetch;
    const acts = await stravaRecent(e.RPZ_DB, senv, await link(), 2, fake);
    expect(acts[0]).toMatchObject({ id: 11, start: t + 120, secs: 2700, power: true, hr: true });
    expect(acts[1]).toMatchObject({ power: false, hr: false });
    const r = await apiRecentRides(e.RPZ_DB, ME, acts);
    expect(r.rides[0].classId).not.toBe('');   // matched within 10 minutes
    expect(r.rides[1].classId).toBe('');
  });

  it('graphs only the rider\'s own activity, with or without power', async () => {
    const mine = (async (url: string) => url.endsWith('/activities/11') ? json({ athlete: { id: 7 } })
      : json({ time: { data: [0, 1] }, heartrate: { data: [120, 125] } })) as unknown as typeof fetch;
    expect(await stravaActivity(e.RPZ_DB, senv, await link(), 11, 0, mine)).toMatchObject({ id: 11, watts: [], heartrate: [120, 125] });
    const theirs = (async () => json({ athlete: { id: 99 } })) as unknown as typeof fetch;
    await expect(stravaActivity(e.RPZ_DB, senv, await link(), 11, 0, theirs)).rejects.toThrow(/isn't one of your/);
  });

  it('disconnects and forgets the sign-in', async () => {
    await stravaDisconnect(e.RPZ_DB, await link(), (async () => json({})) as unknown as typeof fetch);
    expect(await link()).toBeUndefined();
    expect((await apiMe(e.RPZ_DB, ME, user)).rider!.strava).toEqual({ connected: false });
  });

  it('refuses to connect without the secret configured', async () => {
    await expect(stravaConnect(e.RPZ_DB, { STRAVA_CLIENT_ID: '1' }, ME, 'abcdef123456')).rejects.toThrow(/not set up/);
  });
});
