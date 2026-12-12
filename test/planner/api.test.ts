// RPZ Planner API, through the Worker's real routes (src/index.ts).
import { describe, it, expect, beforeAll } from 'vitest';
import { env } from 'cloudflare:workers';
import app from '../../src/index';
import { signSession } from '../../src/rpz/session';
import { buildCatalog } from '../../src/planner/catalog';

const e = env as unknown as Cloudflare.Env;
const ORIGIN = 'https://spinzalot.github.io';
const ADMIN = { provider: 'discord' as const, subject: '100', name: 'Jim', riderId: 'discord:100' };
const RIDER = { provider: 'google' as const, subject: '200', name: 'Someone', riderId: 'google:200' };
let adminToken = '', riderToken = '';

const get = (path: string, headers: Record<string, string> = {}, env2: object = e) =>
  app.request('/planner/api' + path, { headers: { Origin: ORIGIN, ...headers } }, env2);
const auth = (t: string, more: Record<string, string> = {}) => ({ Authorization: 'Bearer ' + t, ...more });
const db = () => e.PLANNER_DB;

// Made-up classes covering every field, including the nulls the contract allows.
const SEG = [60, 360, 1, 360, 900, 2, 900, 2760, 3];
async function load(loadedAt: string) {
  await db().batch([
    db().prepare('delete from planner_classes'), db().prepare('delete from planner_programs'),
    db().prepare('delete from planner_program_rides'), db().prepare('delete from planner_meta'),
    db().prepare(`insert into planner_classes (seq,id,title,instructor,min,type,aired,tss,zone_sec,seg,purged,lang) values
      (1,'aaa','45 min Power Zone Endurance Ride','Denis Morton',45,'PZE','2024-01-02',38.5,'[600,1500,700,0,0,0,0]',?,0,'english'),
      (2,'bbb','30 min "FTP" Test Ride','Matt Wilpers',30,'FTP','2023-05-06',NULL,NULL,NULL,1,NULL)`).bind(JSON.stringify(SEG)),
    db().prepare(`insert into planner_programs (slug,name,start,days,weeks,seq) values
      ('rpz-1','RPZ 1','2024-01-01','Mon,Wed,Thu,Sat',1,1), ('rpz-0','Empty','2023-01-01','Mon',0,0)`),
    db().prepare(`insert into planner_program_rides (slug,pos,week,day,class_id) values
      ('rpz-1',0,1,'Mon','aaa'), ('rpz-1',1,1,'Wed','bbb'), ('rpz-1',2,1,'Thu',NULL)`),
    db().prepare(`insert into planner_meta (key,value) values ('snapshot','2026-11-17 23:00:03'), ('loaded_at',?), ('classes','2')`).bind(loadedAt),
  ]);
}
const EXPECTED = {
  version: 2, snapshot: '2026-11-17 23:00:03',
  classes: [
    { id: 'aaa', title: '45 min Power Zone Endurance Ride', instructor: 'Denis Morton', min: 45, type: 'PZE', aired: '2024-01-02',
      tss: 38.5, zoneSec: [600, 1500, 700, 0, 0, 0, 0], seg: SEG, purged: false, lang: 'english' },
    { id: 'bbb', title: '30 min "FTP" Test Ride', instructor: 'Matt Wilpers', min: 30, type: 'FTP', aired: '2023-05-06',
      tss: null, zoneSec: null, seg: null, purged: true, lang: null },
  ],
  programs: [
    { slug: 'rpz-0', name: 'Empty', start: '2023-01-01', days: ['Mon'], weeks: 0, rides: [] },
    { slug: 'rpz-1', name: 'RPZ 1', start: '2024-01-01', days: ['Mon', 'Wed', 'Thu', 'Sat'], weeks: 1,
      rides: [{ week: 1, day: 'Mon', id: 'aaa' }, { week: 1, day: 'Wed', id: 'bbb' }, { week: 1, day: 'Thu', id: null }] },
  ],
};

beforeAll(async () => {
  adminToken = await signSession(ADMIN, e.SESSION_SECRET);
  riderToken = await signSession(RIDER, e.SESSION_SECRET);
  await db().prepare(`insert into planner_admins (rider_id,name,added_on) values (?,?,'2026-12-12')`).bind(ADMIN.riderId, 'Jim').run();
});

describe('planner access', () => {
  it('answers the CORS preflight for the GitHub Pages origin only', async () => {
    const ok = await app.request('/planner/api/catalog', { method: 'OPTIONS', headers: { Origin: ORIGIN } }, e);
    expect(ok.status).toBe(204);
    expect(ok.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(ok.headers.get('access-control-allow-headers')).toMatch(/Authorization/);
    const other = await app.request('/planner/api/catalog', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } }, e);
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
  });

  for (const path of ['/me', '/catalog']) {
    it(`${path}: 401 signed out, with a bad or expired session; 403 when not on the list`, async () => {
      const out = await get(path);
      expect(out.status).toBe(401);
      expect(out.headers.get('access-control-allow-origin')).toBe(ORIGIN);   // the page can read why
      expect(out.headers.get('cache-control')).toBe('no-store');
      expect((await get(path, auth(adminToken.slice(0, -3) + 'xyz'))).status).toBe(401);
      expect((await get(path, { Authorization: adminToken })).status).toBe(401);           // no "Bearer"
      const old = await signSession(ADMIN, e.SESSION_SECRET, Date.now() - 91 * 86400e3);
      const expired = await get(path, auth(old));
      expect(expired.status).toBe(401);
      expect((await expired.json<any>()).error).toBe('SIGNIN_EXPIRED');
      const no = await get(path, auth(riderToken));
      expect(no.status).toBe(403);
      // The body names the rider id, so a designer can send it to Jim for the allowlist.
      expect(await no.json()).toMatchObject({ ok: false, riderId: 'google:200' });
    });
  }

  it('/me: 200 for an admin, with the loaded snapshot', async () => {
    await load('2026-12-12T10:00:00Z');
    const r = await get('/me', auth(adminToken));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, allowed: true, riderId: 'discord:100', name: 'Jim', snapshot: '2026-11-17 23:00:03' });
  });

  it('is off (404) when PLANNER_ENABLED is not "true"', async () => {
    expect((await get('/me', auth(adminToken), { ...e, PLANNER_ENABLED: 'false' })).status).toBe(404);
  });
});

describe('planner catalog', () => {
  it('503 before any data is loaded', async () => {
    await db().prepare('delete from planner_meta').run();
    expect((await get('/catalog', auth(adminToken))).status).toBe(503);
  });

  it('serves the HANDOFF contract exactly, then from the cache, then 304 for the same version', async () => {
    await load('2026-12-12T11:00:00Z');
    const first = await get('/catalog', auth(adminToken));
    expect(first.status).toBe(200);
    expect(first.headers.get('x-planner-cache')).toBe('build');
    expect(first.headers.get('cache-control')).toBe('private, no-cache');
    expect(first.headers.get('access-control-expose-headers')).toBe('ETag');
    const tag = first.headers.get('etag')!;
    expect(tag).toBe('"2026-11-17_23:00:03@2026-12-12T11:00:00Z"');
    expect(await first.json()).toEqual(EXPECTED);

    const second = await get('/catalog', auth(adminToken));
    expect(second.headers.get('x-planner-cache')).toBe('hit');
    expect(await second.json()).toEqual(EXPECTED);

    const same = await get('/catalog', auth(adminToken, { 'If-None-Match': tag }));
    expect(same.status).toBe(304);
    expect(await same.text()).toBe('');
    // A non-admin still gets 403, even with a valid tag (the check comes first).
    expect((await get('/catalog', auth(riderToken, { 'If-None-Match': tag }))).status).toBe(403);
  });

  it('a new refresh (new loaded_at) changes the tag and rebuilds', async () => {
    await load('2026-12-12T11:00:00Z');
    const before = (await get('/catalog', auth(adminToken))).headers.get('etag')!;
    await load('2026-12-13T09:00:00Z');
    const after = await get('/catalog', auth(adminToken, { 'If-None-Match': before }));
    expect(after.status).toBe(200);
    expect(after.headers.get('x-planner-cache')).toBe('build');
    expect(after.headers.get('etag')).not.toBe(before);
  });

  it('a build reads each catalog row about once (the figure the build logs)', async () => {
    await load('2026-12-12T12:00:00Z');
    const b = await buildCatalog(db(), 'x');
    expect(b.counts).toEqual({ classes: 2, programs: 2, rides: 3 });
    expect(b.rowsRead).toBeGreaterThanOrEqual(7);
    expect(b.rowsRead).toBeLessThanOrEqual(14);
  });
});
