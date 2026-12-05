import { it, expect } from 'vitest';
import { env } from 'cloudflare:workers';
import { apiSync, apiBoot, apiProgress, apiBuddies, apiGroupRide, apiFriendSearch, apiRecentRides } from '../../src/rpz/api';
import { seed, ME, BUDDY } from './fixture';
// Guard for D1 cost: no query the main features run may scan the growing tables (classes, completions)
// instead of using an index. Small tables (challenges, type_rules, riders for now) may be scanned.
it('reads classes and completions by index, never by full scan', async () => {
  const real = (env as any).RPZ_DB as D1Database; await seed(real);
  const seen: string[] = [];
  const spy = new Proxy(real, { get(t, k) {
    if (k === 'prepare') return (q: string) => { seen.push(q); return t.prepare(q); };
    const v = (t as any)[k]; return typeof v === 'function' ? v.bind(t) : v; } });
  const user = { sub: '111', email: 'me@example.com', name: 'Jim' };
  await apiBoot(spy, ME, user, 'P29'); await apiProgress(spy, ME, 'P29', false, true); await apiProgress(spy, ME, 'CW-PZ', false, true);
  await apiBuddies(spy, ME, 'P29', [BUDDY], true).catch(() => {}); await apiGroupRide(spy, ME, 'P29').catch(() => {});
  await apiSync(spy, ME, user, 'Workout Timestamp,Live/On-Demand,Instructor Name,Length (minutes),Fitness Discipline,Type,Title,Class Timestamp\n' +
    '2026-11-10 06:00 (-06),On Demand,Charlotte Weidenbach,30,Cycling,,30 min Power Zone Ride,2024-02-16 08:00 (-06)');
  await apiFriendSearch(spy, ME, 'fi'); await apiRecentRides(spy, ME, [{ id: 1, name: 'x', start: 1794000000, secs: 60, sport: '', power: true, hr: true }]);
  const out: string[] = [];
  for (const q of [...new Set(seen)]) {
    if (!/^\s*select/i.test(q)) continue;
    const n = (q.match(/\?/g) || []).length;
    const plan = (await real.prepare('explain query plan ' + q).bind(...new Array(n).fill('x')).all()).results.map((r: any) => r.detail);
    if (plan.some((d: string) => /^SCAN (c|k|classes|completions)\b/.test(d))) out.push(q.slice(0, 260) + '\n   -> ' + plan.join(' | '));
  }
  expect(out.join('\n\n')).toBe('');
});
