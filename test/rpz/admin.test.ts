import { describe, it, expect, beforeAll } from 'vitest';
import { env } from 'cloudflare:workers';
import { apiMe, apiAdminList, type RpzEnv } from '../../src/rpz/api';
import { seed, ME, BUDDY } from './fixture';

const e = env as unknown as RpzEnv;
const user = { sub: '111', email: 'me@example.com', name: 'Jim' };
const s = (sql: string, ...v: unknown[]) => e.RPZ_DB.prepare(sql).bind(...v);

beforeAll(async () => {
  await seed(e.RPZ_DB);
  await e.RPZ_DB.batch([
    s(`insert into strava_links (rider_id,athlete_id,name,ftp,access,refresh,expires_at,connected_on) values
       (?,7,'Jim S',250,'A','R',9e9,'2026-11-01T00:00:00.000Z'),(?,8,'Ryan F',0,'A','R',9e9,'2026-11-20T00:00:00.000Z'),
       ('google:gone',9,'Nobody',0,'A','R',9e9,'')`, ME, BUDDY),
    s(`insert into identities (provider,subject,rider_id,name,added_on) values
       ('google','111',?,'','2026-10-01'),('google','222',?,'','2026-10-05'),('discord','d1',?,'','2026-11-02')`, ME, BUDDY, ME),
  ]);
});

describe('admin', () => {
  it('is not an admin by default and cannot list Strava riders', async () => {
    expect((await apiMe(e.RPZ_DB, BUDDY, user)).admin).toBe(false);
    await expect(apiAdminList(e.RPZ_DB, BUDDY, 'strava', '')).rejects.toThrow(/Admins only/);
  });
  it('lists Peloton usernames only, for an admin by rider', async () => {
    await s(`insert into admin_riders (rider_id) values (?)`, ME).run();
    expect((await apiMe(e.RPZ_DB, ME, user)).admin).toBe(true);
    const r = await apiAdminList(e.RPZ_DB, ME, 'strava', '');
    expect(r.rows.map((x) => x.username)).toEqual(['TheFinder', 'spinzalot']);   // newest first
    expect(r.rows[0].on).toBe('2026-11-20T00:00:00.000Z');
    expect((await apiAdminList(e.RPZ_DB, ME, 'strava', '', 'name')).rows.map((x) => x.username)).toEqual(['spinzalot', 'TheFinder']);   // A–Z
    expect(r.counts).toEqual({ strava: 3, discord: 1, google: 2, reddit: 0 });
    expect(JSON.stringify(r)).not.toMatch(/Jim S|Ryan F|"A"/);
  });
  it('searches any part of the username, any case, within one list', async () => {
    expect((await apiAdminList(e.RPZ_DB, ME, 'google', 'FIND')).rows.map((x) => x.username)).toEqual(['TheFinder']);
    expect((await apiAdminList(e.RPZ_DB, ME, 'discord', 'find')).rows).toEqual([]);
    expect((await apiAdminList(e.RPZ_DB, ME, 'google', '%')).rows).toEqual([]);   // wildcards are literal
    await expect(apiAdminList(e.RPZ_DB, ME, 'bogus', '')).rejects.toThrow(/Unknown list/);
  });
  it('still honours the older admins-by-email table', async () => {
    await s(`insert into admins (email) values ('b@example.com')`).run();
    expect((await apiMe(e.RPZ_DB, BUDDY, user)).admin).toBe(true);
  });
});
