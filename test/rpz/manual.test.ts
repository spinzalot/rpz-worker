import { describe, it, expect, beforeAll } from 'vitest';
import { env } from 'cloudflare:workers';
import { clearBuddiesShared, rpzApi, type RpzEnv } from '../../src/rpz/api';
import { seed, ME } from './fixture';

// Hand checks (gray ✓) on a library Challenge, through the real route: the same toggleManual the Program grid uses.
const e = env as unknown as RpzEnv;
const me = { sub: '111', email: 'me@example.com', name: 'Jim' };
const buddy = { sub: '222', email: 'b@example.com', name: 'Finder' };
const L1 = 'a'.repeat(32), L2 = 'b'.repeat(32), L3 = 'c'.repeat(32), P1 = 'd'.repeat(32);

beforeAll(async () => {
  await seed(e.RPZ_DB);
  const s = (sql: string, ...v: unknown[]) => e.RPZ_DB.prepare(sql).bind(...v);
  await e.RPZ_DB.batch([
    // A library challenge that counts from 2026 on, and a program with a class of its own.
    s(`insert into challenges (id,name,kind,instructors,types,count_from,count_to,status,library_refreshed_on,hidden_by_default)
       values ('LIB','Library test','Library','Charlotte Weidenbach','PZ,PZE','2026-01-01',null,'Active',null,0),
              ('PRG','Program test','Program','Multiple','PZ','2026-11-02','2026-12-27','Active',null,0)`),
    s(`insert into classes (challenge_id,peloton_class_id,class_key,title,instructor,length_min,type,air_epoch,week,slot,retired,source,seq) values
       ('LIB',?,'1760000000|45|45 min power zone ride','45 min Power Zone Ride','Charlotte Weidenbach',45,'PZ',1760000000,null,'',0,'Library',1),
       ('LIB',?,'1760100000|60|60 min power zone endurance ride','60 min Power Zone Endurance Ride','Charlotte Weidenbach',60,'PZE',1760100000,null,'',0,'Library',2),
       ('LIB',?,'1690000000|45|45 min power zone ride','45 min Power Zone Ride','Charlotte Weidenbach',45,'PZ',1690000000,null,'',0,'Library',3),
       ('PRG',?,'1750000000|30|30 min power zone ride','30 min Power Zone Ride','Denis Morton',30,'PZ',1750000000,1,'Mon',0,'Library',4)`, L1, L2, L3, P1),
    // L3: ridden in 2023, before the window opens (shown with ↺, not counted).
    s(`insert into completions (rider_id,ridden_at,class_key,source) values (?,1700000000,'1690000000|45|45 min power zone ride','sync')`, ME),
  ]);
  await clearBuddiesShared(['LIB']);
});

type Cls = { id: string; done: boolean; manual: boolean; otherAt: number };
function as(user: typeof me) {
  const app = rpzApi(async () => user);
  return async <T>(action: string, body: Record<string, unknown> = {}) => {
    const res = await app.request('/', { method: 'POST', body: JSON.stringify({ token: 't', action, ...body }) }, e);
    return res.json<{ ok: boolean; data: T; error?: string }>();
  };
}
const progress = async () => {
  const r = await as(me)<{ done: number; total: number; classes: Cls[] }>('progress', { challengeId: 'LIB', includeRetired: true, includePrograms: true });
  return { ...r.data, byId: Object.fromEntries(r.data.classes.map((c) => [c.id, c])) };
};

describe('hand checks on a library challenge', () => {
  it('marks a class done: progress counts it as a gray check', async () => {
    expect((await progress()).done).toBe(0);
    const r = await as(me)<{ manual: boolean }>('toggleManual', { challengeId: 'LIB', classId: L1 });
    expect(r).toMatchObject({ ok: true, data: { manual: true } });
    const p = await progress();
    expect(p).toMatchObject({ done: 1, total: 3 });
    expect(p.byId[L1]).toMatchObject({ done: true, manual: true });
  });

  it('buddies: gone from my list, and other riders no longer see me needing it', async () => {
    const mine = await as(me)<{ classes: { id: string }[] }>('buddies', { challengeId: 'LIB', includePrograms: true });
    expect(mine.data.classes.map((c) => c.id).sort()).toEqual([L2, L3]);
    await clearBuddiesShared(['LIB']);   // other riders' marks are part of the 5-minute shared read
    const theirs = await as(buddy)<{ classes: { id: string; buddies: string[] }[] }>('buddies', { challengeId: 'LIB', includePrograms: true });
    const by = Object.fromEntries(theirs.data.classes.map((c) => [c.id, c.buddies]));
    expect(by[L1]).toEqual([]);
    expect(by[L2]).toEqual(['spinzalot']);
  });

  it('counts a class ridden only outside the window, and keeps its ↺ date for unchecking', async () => {
    expect((await progress()).byId[L3]).toMatchObject({ done: false, otherAt: 1700000000 });
    await as(me)('toggleManual', { challengeId: 'LIB', classId: L3 });
    const p = await progress();
    expect(p.done).toBe(2);
    expect(p.byId[L3]).toMatchObject({ done: true, manual: true, otherAt: 1700000000 });
  });

  it('a second toggle removes the mark', async () => {
    const r = await as(me)<{ manual: boolean }>('toggleManual', { challengeId: 'LIB', classId: L1 });
    expect(r.data).toEqual({ manual: false });
    const p = await progress();
    expect(p.done).toBe(1);
    expect(p.byId[L1]).toMatchObject({ done: false, manual: false });
  });

  it("refuses a class that isn't in the challenge", async () => {
    const r = await as(me)('toggleManual', { challengeId: 'LIB', classId: P1 });
    expect(r).toMatchObject({ ok: false, error: 'Unknown class.' });
  });
});
