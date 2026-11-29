import { describe, it, expect, beforeAll } from 'vitest';
import { env } from 'cloudflare:workers';
import { apiMe, apiAdminStrava, type RpzEnv } from '../../src/rpz/api';
import { seed, ME, BUDDY } from './fixture';

const e = env as unknown as RpzEnv;
const user = { sub: '111', email: 'me@example.com', name: 'Jim' };
const s = (sql: string, ...v: unknown[]) => e.RPZ_DB.prepare(sql).bind(...v);

beforeAll(async () => {
  await seed(e.RPZ_DB);
  await e.RPZ_DB.batch([
    s(`insert into strava_links (rider_id,athlete_id,name,ftp,access,refresh,expires_at) values
       (?,7,'Jim S',250,'A','R',9e9),(?,8,'Ryan F',0,'A','R',9e9),('google:gone',9,'Nobody',0,'A','R',9e9)`, ME, BUDDY),
  ]);
});

describe('admin', () => {
  it('is not an admin by default and cannot list Strava riders', async () => {
    expect((await apiMe(e.RPZ_DB, BUDDY, user)).admin).toBe(false);
    await expect(apiAdminStrava(e.RPZ_DB, BUDDY)).rejects.toThrow(/Admins only/);
  });
  it('lists Peloton usernames only, for an admin by rider', async () => {
    await s(`insert into admin_riders (rider_id) values (?)`, ME).run();
    expect((await apiMe(e.RPZ_DB, ME, user)).admin).toBe(true);
    const r = await apiAdminStrava(e.RPZ_DB, ME);
    expect(r).toEqual({ strava: ['spinzalot', 'TheFinder'] });
    expect(JSON.stringify(r)).not.toMatch(/Jim S|Ryan F|"A"/);
  });
  it('still honours the older admins-by-email table', async () => {
    await s(`insert into admins (email) values ('b@example.com')`).run();
    expect((await apiMe(e.RPZ_DB, BUDDY, user)).admin).toBe(true);
  });
});
