import { it, expect, beforeAll } from 'vitest';
import { env } from 'cloudflare:workers';
import { apiSync, type RpzEnv } from '../../src/rpz/api';
import { seed, BUDDY, HIDDEN } from './fixture';
// An ordinary sync reads only classes that aired near the file's classes; a big file (full sync) reads every
// active class. Both must give the same answers.
const e = env as unknown as RpzEnv;
const user = { sub: 'x', email: '', name: 'x' };
const HEADER = 'Workout Timestamp,Live/On-Demand,Instructor Name,Length (minutes),Fitness Discipline,Type,Title,Class Timestamp,Total Output';
const rides = [
  '2026-11-10 06:00 (-06),On Demand,Charlotte Weidenbach,30,Cycling,,30 min Power Zone Ride,2024-02-16 08:00 (-06),300',
  '2026-11-12 06:00 (-06),On Demand,Denis Morton,60,Cycling,,60 min Power Zone Ride,2025-06-16 13:53 (-05),500',
];
// 160 unmatched cycling rides, a week apart, push a file past the targeted limit.
const filler = Array.from({ length: 160 }, (_, i) => {
  const d = new Date(Date.UTC(2023, 0, 1) + i * 7 * 864e5).toISOString().slice(0, 10);
  return `${d} 07:00 (-06),On Demand,Ben Alldis,30,Cycling,,30 min Pop Ride,${d} 06:00 (-06),200`;
});
function rowsRead(db: D1Database) {
  let n = 0; const sqls: string[] = [];
  const db2 = new Proxy(db, { get(t, k) {
    if (k === 'prepare') return (q: string) => { sqls.push(q); return t.prepare(q); };
    if (k === 'batch') return async (s: D1PreparedStatement[]) => { const r = await t.batch(s); for (const x of r) n += x.meta?.rows_read ?? 0; return r; };
    const v = Reflect.get(t, k); return typeof v === 'function' ? v.bind(t) : v; } });
  return { db: db2 as D1Database, read: () => n, sqls };
}
const doneLines = (report: string) => report.split('\n').filter((l) => /done$/.test(l)).sort();

beforeAll(async () => {
  await seed(e.RPZ_DB);
  // A far-away class in another challenge, so a targeted read can be told apart from reading everything.
  await e.RPZ_DB.prepare(`insert into classes (challenge_id,peloton_class_id,class_key,title,instructor,length_min,type,air_epoch,source,seq)
    values ('OLD','far','1600000000|45|45 min power zone ride','45 min Power Zone Ride','Matt Wilpers',45,'PZ',1600000000,'Library',50)`).run();
});

it('an ordinary sync and a full sync give the same credit and report', async () => {
  const t = rowsRead(e.RPZ_DB), f = rowsRead(e.RPZ_DB);
  const small = await apiSync(t.db, HIDDEN, user, [HEADER, ...rides].join('\n'));
  const big = await apiSync(f.db, BUDDY, user, [HEADER, ...rides, ...filler].join('\n'));
  expect(small.newly).toEqual(big.newly);
  expect(small.newly.map((n) => n.id).sort()).toEqual(['CW-PZ', 'P29']);
  expect(doneLines(small.report)).toEqual(doneLines(big.report));
  expect(small.report).toMatch(/2 matched.*, 2 new\./);
  expect(small.report).toMatch(/Other challenges: no new rides\./);   // OLD had none
  // Ordinary: classes by air time (the far class isn't read). Full: every active class by challenge.
  const byAir = (q: string[]) => q.some((x) => /from "classes" where "air_epoch" >= \?/.test(x));
  expect(byAir(t.sqls)).toBe(true);
  expect(byAir(f.sqls)).toBe(false);
  // (Rows read are compared at scale in the bench; with this tiny fixture both are under 100.)
});

it('a sync with nothing new counts no challenges', async () => {
  const r = await apiSync(e.RPZ_DB, HIDDEN, user, [HEADER, ...rides].join('\n'));
  expect(r.report).toMatch(/0 new\.\n  Challenges: no new rides\./);
  expect(r.newly).toEqual([]);
});
