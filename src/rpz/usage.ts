// Usage for cost reports. Every API request adds to one row per (UTC day, action): requests, errors,
// D1 round trips, rows read, rows written and server time. Active riders are counted per day, never listed.
// Cloudflare's own daily totals (Worker requests, D1 queries and rows) are imported from its GraphQL
// analytics on demand, which also fills in the days before this was recorded (Cloudflare keeps ~30 days).
// The recording is one extra batched write per request, sent after the response (waitUntil).
import { sql } from 'kysely';
import { qb } from './db';

export type UsageEnv = { RPZ_DB: D1Database; CF_ANALYTICS_TOKEN?: string; CF_ACCOUNT_ID?: string; CF_D1_ID?: string; CF_SCRIPT_NAME?: string };
export type Tally = { action: string; rider: string; trips: number; read: number; written: number; ms: number; error: boolean };

const today = () => new Date().toISOString().slice(0, 10);

/** One batched write: this request's tally, and (once a day per rider) the active-rider mark. */
export function recordUsage(db: D1Database, t: Tally) {
  const day = today();
  const up = qb.insertInto('usage_daily').values({
    day, action: t.action, requests: 1, errors: t.error ? 1 : 0, trips: t.trips, rows_read: t.read, rows_written: t.written, ms: t.ms,
  }).onConflict((oc) => oc.columns(['day', 'action']).doUpdateSet({
    requests: sql`requests + 1`, errors: sql`errors + excluded.errors`, trips: sql`trips + excluded.trips`,
    rows_read: sql`rows_read + excluded.rows_read`, rows_written: sql`rows_written + excluded.rows_written`, ms: sql`ms + excluded.ms`,
  })).compile();
  const st = [db.prepare(up.sql).bind(...(up.parameters as unknown[]))];
  if (t.rider) {
    const r = qb.insertInto('usage_riders').values({ day, rider_id: t.rider }).onConflict((oc) => oc.doNothing()).compile();
    st.push(db.prepare(r.sql).bind(...(r.parameters as unknown[])));
  }
  if (t.action === 'boot') {   // keep the active-rider marks 60 days (counts per day stay in the report)
    const cut = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
    const d = qb.deleteFrom('usage_riders').where('day', '<', cut).compile();
    st.push(db.prepare(d.sql).bind(...(d.parameters as unknown[])));
  }
  return db.batch(st);
}

const cutDay = (days: number) => new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);

/** The admin report: per day for the last 31 days, and per action for the last 7 and 30 days. */
export async function usageReport(db: D1Database) {
  const since = cutDay(31);
  const q = [
    qb.selectFrom('usage_daily').select(['day', sql<number>`sum(requests)`.as('requests'), sql<number>`sum(errors)`.as('errors'),
      sql<number>`sum(rows_read)`.as('rows_read'), sql<number>`sum(rows_written)`.as('rows_written'), sql<number>`sum(ms)`.as('ms')])
      .where('day', '>=', since).groupBy('day').orderBy('day', 'desc').limit(40),
    qb.selectFrom('usage_riders').select(['day', sql<number>`count(*)`.as('riders')]).where('day', '>=', since).groupBy('day').limit(40),
    qb.selectFrom('usage_cf').selectAll().where('day', '>=', since).orderBy('day', 'desc').limit(40),
    qb.selectFrom('usage_daily').select(['action', sql<number>`sum(requests)`.as('requests'), sql<number>`sum(errors)`.as('errors'),
      sql<number>`sum(trips)`.as('trips'), sql<number>`sum(rows_read)`.as('rows_read'), sql<number>`sum(rows_written)`.as('rows_written'),
      sql<number>`sum(ms)`.as('ms')]).where('day', '>=', cutDay(30)).groupBy('action').orderBy(sql`sum(requests)`, 'desc').limit(60),
    qb.selectFrom('usage_riders').select(sql<number>`count(distinct rider_id)`.as('n')).where('day', '>=', cutDay(30)),
    // Riders from the riders table itself (covers the time before usage was recorded).
    qb.selectFrom('riders').select([sql<number>`count(*)`.as('total'),
      sql<number>`sum(last_sync_on >= ${cutDay(30)})`.as('synced30'), sql<number>`sum(last_sync_on >= ${cutDay(7)})`.as('synced7'),
      sql<number>`sum(joined_on >= ${cutDay(30)})`.as('joined30')]).where('status', '=', 'Active'),
    qb.selectFrom('usage_daily').select(sql<string>`min(day)`.as('since')),
  ].map((x) => { const c = x.compile(); return db.prepare(c.sql).bind(...(c.parameters as unknown[])); });
  const res = await db.batch(q);
  type R = Record<string, number | string>;
  const [ours, riders, cf, actions, uniq, rt, first] = res.map((r) => (r.results || []) as R[]);
  const byDay = new Map<string, R>();
  const row = (d: string) => { if (!byDay.has(d)) byDay.set(d, { day: d }); return byDay.get(d)!; };
  for (const r of ours) Object.assign(row(String(r.day)), { requests: r.requests, errors: r.errors, rows_read: r.rows_read, rows_written: r.rows_written, ms: r.ms });
  for (const r of riders) row(String(r.day)).riders = r.riders;
  for (const r of cf) Object.assign(row(String(r.day)), { cf_requests: r.requests, cf_errors: r.errors, cf_read_queries: r.read_queries,
    cf_write_queries: r.write_queries, cf_rows_read: r.rows_read, cf_rows_written: r.rows_written });
  const days = [...byDay.values()].sort((a, b) => String(b.day).localeCompare(String(a.day)));
  return { days, actions, riders30: Number(uniq[0]?.n) || 0, cfUpdated: String(cf[0]?.updated_on || ''),
    since: String(first[0]?.since || ''), today: today(),
    ridersTotal: Number(rt[0]?.total) || 0, synced30: Number(rt[0]?.synced30) || 0, synced7: Number(rt[0]?.synced7) || 0,
    joined30: Number(rt[0]?.joined30) || 0 };
}

/** Pull Cloudflare's daily totals for the last 30 days (Worker requests and errors; D1 queries and rows)
 *  into usage_cf. Needs a read-only analytics API token as the CF_ANALYTICS_TOKEN secret. */
export async function importCloudflare(env: UsageEnv, fetcher: typeof fetch = fetch) {
  if (!env.CF_ANALYTICS_TOKEN) throw new Error('NO_TOKEN');
  const from = cutDay(30), to = today();
  const query = `query($a: String!, $db: String!, $s: String!, $from: Date!, $to: Date!) { viewer { accounts(filter: { accountTag: $a }) {
    d1: d1AnalyticsAdaptiveGroups(limit: 100, filter: { databaseId: $db, date_geq: $from, date_leq: $to }) {
      sum { readQueries writeQueries rowsRead rowsWritten } dimensions { date } }
    w: workersInvocationsAdaptive(limit: 100, filter: { scriptName: $s, date_geq: $from, date_leq: $to }) {
      sum { requests errors } dimensions { date } } } } }`;
  const res = await fetcher('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST', headers: { Authorization: 'Bearer ' + env.CF_ANALYTICS_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { a: env.CF_ACCOUNT_ID, db: env.CF_D1_ID, s: env.CF_SCRIPT_NAME || 'rpz-worker', from, to } }),
  });
  type G = { data?: { viewer?: { accounts?: { d1?: { sum: Record<string, number>; dimensions: { date: string } }[];
    w?: { sum: Record<string, number>; dimensions: { date: string } }[] }[] } }; errors?: { message: string }[] };
  const j = await res.json<G>();
  if (!res.ok || j.errors?.length) throw new Error('CF_' + (j.errors?.[0]?.message || res.status));
  const acct = j.data?.viewer?.accounts?.[0] || {};
  const days = new Map<string, Record<string, number>>();
  const at = (d: string) => { if (!days.has(d)) days.set(d, {}); return days.get(d)!; };
  for (const r of acct.d1 || []) Object.assign(at(r.dimensions.date), { read_queries: r.sum.readQueries || 0, write_queries: r.sum.writeQueries || 0,
    rows_read: r.sum.rowsRead || 0, rows_written: r.sum.rowsWritten || 0 });
  for (const r of acct.w || []) { const d = at(r.dimensions.date); d.requests = (d.requests || 0) + (r.sum.requests || 0); d.errors = (d.errors || 0) + (r.sum.errors || 0); }
  const now = new Date().toISOString();
  const st = [...days.entries()].map(([day, v]) => {
    const vals = { day, requests: v.requests || 0, errors: v.errors || 0, read_queries: v.read_queries || 0, write_queries: v.write_queries || 0,
      rows_read: v.rows_read || 0, rows_written: v.rows_written || 0, updated_on: now };
    const c = qb.insertInto('usage_cf').values(vals).onConflict((oc) => oc.column('day').doUpdateSet(vals)).compile();
    return env.RPZ_DB.prepare(c.sql).bind(...(c.parameters as unknown[]));
  });
  if (st.length) await env.RPZ_DB.batch(st);
  return { days: st.length };
}
