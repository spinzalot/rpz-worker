// The RedditPZ JSON API. Same contract as the Apps Script prototype's doPost, so the page only
// changes the address it posts to: { token, action, ...params } -> { ok, data | error, ms }.
//
// Each call is split into its queries and a build step, so several calls can share ONE D1 batch:
// boot (profile + progress + buddies) is a single round trip like the others.
import { Hono } from 'hono';
import { sql, type Compilable } from 'kysely';
import type { SelectQueryBuilder } from 'kysely';
import { qb, type RpzDatabase, type RiderRow, type ChallengeRow, type ClassRow } from './db';
import { verifyGoogleIdToken, type GoogleUser } from './auth';
import { signSession, verifySession, discordIdentity, PROVIDERS, type Provider, type Who } from './session';
import { countWindow, inWindow, programWeek1, dayStart, addDays, tzOffset, RPZ_TZ } from './dates';
import { readCsvRides, matchParsed, classSpans, typeClassifier, type MatchedRide } from './match';
import { recordUsage, usageReport, importCloudflare, type UsageEnv, type Tally } from './usage';
import { stravaLinkQuery, stravaStatus, stravaConnect, stravaDisconnect, stravaPower, stravaRecent, stravaActivity, type StravaEnv, type StravaLink } from './strava';

export interface RpzEnv extends StravaEnv, UsageEnv {
  RPZ_DB: D1Database;
  RPZ_ENABLED: string;
  GOOGLE_CLIENT_ID: string;
  ALLOWED_ORIGINS: string;
  SESSION_SECRET?: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  FEEDBACK_WEBHOOK?: string;   // secret: a Discord channel webhook URL that beta feedback is posted to (optional)
  DISCORD_REDIRECT_URI?: string;
}
/** Who is asking, as the calls need it: display name, and the sign-in used (for joining). */
export interface User { name: string; email?: string; provider?: Provider; subject?: string; sub?: string }
export type Verify = (token: unknown, clientId: string) => Promise<GoogleUser>;

const ACTIONS = new Set(['signin', 'link', 'unlink', 'boot', 'me', 'progress', 'buddies', 'sync', 'join', 'settings', 'challengeView',
  'toggleManual', 'friendSearch', 'friendAdd', 'friendRemove', 'image', 'stravaConnect', 'stravaDisconnect', 'power',
  'groupRide', 'groupRsvp', 'adminList', 'recentRides', 'rideTraces', 'adminUsage', 'adminCfImport',
  'powerSave', 'savePower', 'powerTrace', 'feedback', 'adminFeedback', 'adminFeedbackDelete']);
const CLASS_RE = /^[0-9a-f]{32}$/;
const MAX_CSV = 8 * 1024 * 1024;
const SYNC_TARGETED_MAX = 150;   // cycling rides in a file read with only nearby classes (an ordinary sync sends a few dozen)   // a full Peloton history is about 1 MB
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const USERNAME_RE = /^[A-Za-z0-9_.-]{1,40}$/;
const PELOTON_ID_RE = /^[0-9a-f]{32}$/;

import { UserError } from './errors';
import { sendFeedback, listFeedback, deleteFeedback } from './feedback';
import { setPowerSave, savePower, powerTraceJson, savedList, powerOnFor, KEEP as POWER_KEEP } from './power';
export { UserError };

/** A call's queries plus how to turn their rows into the response. */
interface Part<T> { queries: Compilable<unknown>[]; build: (rows: unknown[][]) => T }

/** Runs any number of parts in one D1 batch. */
/** What one request cost in D1: round trips, rows read and rows written (D1's billing units). Returned
 *  with each response so the page's ?debug view shows it; nothing is logged. */
export interface Meter { trips: number; read: number; written: number }
function metered(db: D1Database, meter: Meter): D1Database {
  return new Proxy(db, {
    get(target, prop) {
      if (prop === 'batch') return async (stmts: D1PreparedStatement[]) => {
        const res = await target.batch(stmts);
        meter.trips++;
        for (const r of res) { meter.read += r.meta?.rows_read ?? 0; meter.written += r.meta?.rows_written ?? 0; }
        return res;
      };
      const v = Reflect.get(target, prop);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}

async function run<const P extends readonly Part<unknown>[]>(db: D1Database, parts: P):
    Promise<{ [K in keyof P]: P[K] extends Part<infer T> ? T : never }> {
  const all = parts.flatMap((p) => p.queries);
  const results = await db.batch(all.map((q) => {
    const c = q.compile();
    return db.prepare(c.sql).bind(...(c.parameters as unknown[]));
  }));
  let i = 0;
  return parts.map((p) => {
    const rows = results.slice(i, i + p.queries.length).map((r) => r.results);
    i += p.queries.length;
    return p.build(rows);
  }) as { [K in keyof P]: P[K] extends Part<infer T> ? T : never };
}

// ---------- shared helpers ----------

function visibilityOf(r: Pick<RiderRow, 'visibility' | 'buddy_opt_in'>): string {
  const v = (r.visibility || '').trim();
  if (v === 'Everyone' || v === 'Friends' || v === 'Nobody') return v;
  return r.buddy_opt_in ? 'Everyone' : 'Nobody';
}
function checkActive(r: RiderRow | undefined): void {
  if (r && r.status !== 'Active') throw new UserError('This account is not active. Contact the RedditPZ admins.');
}
function requireRider(r: RiderRow | undefined): RiderRow {
  if (!r) throw new UserError('Please join first.');
  checkActive(r);
  return r;
}
function parseView(text: string) {
  const plus = new Set<string>(), minus = new Set<string>();
  (text || '').split(',').map((t) => t.trim()).forEach((t) => {
    if (t[0] === '+') plus.add(t.slice(1)); else if (t[0] === '-') minus.add(t.slice(1));
  });
  return { plus, minus };
}
const riderQuery = (riderId: string) => qb.selectFrom('riders').selectAll().where('rider_id', '=', riderId);
const challengeQuery = (id: string) => qb.selectFrom('challenges').selectAll().where('id', '=', id).where('status', '=', 'Active');

/** Groups classes by key, in load order (twins sharing a key are credited in this order). */
function groupByKey(classes: ClassRow[]): Map<string, ClassRow[]> {
  const groups = new Map<string, ClassRow[]>();
  for (const c of classes) {
    if (!groups.has(c.class_key)) groups.set(c.class_key, []);
    groups.get(c.class_key)!.push(c);
  }
  return groups;
}

// ---------- friends list ----------

type FriendListRow = { peloton_username: string; visibility: string; buddy_opt_in: number; lists_me: number; verified_on: string | null };
/** My friends list, and whether each one shares with me. The inner lookup is one primary-key
 *  seek per friend, and the outer side is my own short list, not a growing table. */
const friendsQuery = (riderId: string) =>
  qb.selectFrom('friends as f').innerJoin('riders as r', 'r.rider_id', 'f.friend_id')
    .select(['r.peloton_username', 'r.visibility', 'r.buddy_opt_in', 'r.verified_on',
      sql<number>`exists (select 1 from friends f2 where f2.rider_id = r.rider_id and f2.friend_id = ${riderId})`.as('lists_me')])
    .where('f.rider_id', '=', riderId).where('r.status', '=', 'Active').limit(500);
const buildFriends = (rows: FriendListRow[]) => rows.map((f) => ({
  username: f.peloton_username,
  verified: !!f.verified_on,
  sharing: visibilityOf(f) === 'Everyone' || (visibilityOf(f) === 'Friends' && !!f.lists_me),
})).sort((a, b) => a.username.localeCompare(b.username));

// ---------- me ----------

/** Per active challenge, the oldest air time among classes added on or after my last sync's day: when they all
 *  aired recently, an ordinary sync (which reads back a week from my newest ride) finds them, no full sync.
 *  Index classes_by_added (challenge_id, added_on): reads only the newly added classes. */
const addedSinceSyncQuery = (riderId: string) =>
  qb.selectFrom('challenges as ch').crossJoin('classes as c').whereRef('c.challenge_id', '=', 'ch.id')
    .select(['c.challenge_id', sql<number>`min(c.air_epoch)`.as('air_from')])
    .where('ch.status', '=', 'Active')
    .where(sql<boolean>`c.added_on >= (select substr(last_sync_on, 1, 10) from riders where rider_id = ${riderId})`)
    .groupBy('c.challenge_id');
const owedList = (s: string | null | undefined) => String(s || '').split(',').filter(Boolean);

export function meQuery(riderId: string, user: User): Part<ReturnType<typeof buildMe>> {
  return {
    queries: [
      riderQuery(riderId),
      // Primary key prefix (rider_id, ridden_at): reads one index entry.
      qb.selectFrom('completions').select(sql<number>`max(ridden_at)`.as('last')).where('rider_id', '=', riderId),
      friendsQuery(riderId),
      qb.selectFrom('challenges').selectAll().where('status', '=', 'Active').limit(100),
      // Weeks per active program (display only): one seek per program to the end of index classes_by_week
      // (challenge_id, week), instead of reading every class of every program.
      qb.selectFrom('challenges as ch')
        .select(['ch.id as challenge_id',
          sql<number>`(select max(c.week) from classes c where c.challenge_id = ch.id)`.as('weeks')])
        .where('ch.kind', '=', 'Program').where('ch.status', '=', 'Active').limit(100),
      qb.selectFrom('type_rules').select(['type', 'grid_order']).where('grid_order', 'is not', null).orderBy('grid_order').limit(50),
      stravaLinkQuery(riderId),
      qb.selectFrom('identities').select(['provider', 'name']).where('rider_id', '=', riderId).limit(10),
      adminQuery(riderId),
      // Saved Peloton power: which rides (no traces), newest first. Primary key prefix: a few index entries.
      qb.selectFrom('power_traces').select(['workout_id', 'class_id', 'ridden_at', 'title', 'length_min']).where('rider_id', '=', riderId)
        .orderBy('ridden_at', 'desc').limit(POWER_KEEP),
      addedSinceSyncQuery(riderId),
    ],
    build: (rows) => buildMe(rows, user),
  };
}

function buildMe(rows: unknown[][], user: User) {
  const [riders, last, friends, challenges, weeks, rules, strava, ids, admin, power, added] = rows as [
    RiderRow[], { last: number | null }[],
    FriendListRow[], ChallengeRow[], { challenge_id: string; weeks: number | null }[], { type: string }[], StravaLink[],
    { provider: string; name: string }[], { admin: number }[], { workout_id: string; class_id: string; ridden_at: number; title: string; length_min: number }[],
    { challenge_id: string; air_from: number }[]];
  const r = riders[0];
  checkActive(r);
  const weekOf = new Map(weeks.map((w) => [w.challenge_id, Number(w.weeks) || 0]));
  const addedFrom = new Map((added || []).map((a) => [a.challenge_id, Number(a.air_from) || 0]));
  const view = parseView(r?.challenge_view || '');
  return {
    email: user.email || '',
    name: user.name,
    // Sign-in methods on this account, in button order (Discord, Reddit, Google).
    signins: PROVIDERS.filter((p) => (ids || []).some((i) => i.provider === p))
      .map((p) => ({ provider: p, name: (ids || []).find((i) => i.provider === p)!.name })),
    rider: r ? {
      pelotonUsername: r.peloton_username, discordName: r.discord_name, visibility: visibilityOf(r),
      // Verified by sync (Rides Sync's Peloton account matched); the id lets the page check a renamed account's rides.
      verified: !!r.verified_on, verifiedOn: r.verified_on || '', pelotonUserId: r.peloton_user_id || '',
      lastSync: r.last_sync_on || '', lastRideAt: Number(last[0]?.last) || 0,
      strava: stravaStatus(strava[0]),
      // Saved Peloton power (Settings, off by default) and which rides are saved.
      powerSave: !!Number(r.power_save), powerRides: savedList(power || []),
      // Challenges with classes my syncs haven't covered (added after older rides I'd already synced): showing one
      // asks for a full sync. Only active challenges.
      fullOwed: owedList(r.full_owed).filter((id) => challenges.some((c) => c.id === id)),
    } : null,
    friends: r ? buildFriends(friends) : [],
    challenges: challenges.map((c) => {
      const byDefault = !!c.hidden_by_default;
      return {
        id: c.id, name: c.name, kind: c.kind, refreshedOn: c.library_refreshed_on || '',
        // Oldest air time (epoch s) of classes added since my last sync's day; 0 if none (the app then assumes old ones).
        addedAirFrom: addedFrom.get(c.id) || 0,
        week1: c.kind === 'Program' ? programWeek1(c.count_to, weekOf.get(c.id) || 0) : '',
        hiddenByDefault: byDefault,
        hidden: byDefault ? !view.plus.has(c.id) : view.minus.has(c.id),
      };
    }),
    typeOrder: rules.map((t) => t.type),
    admin: !!(r && Number(admin[0]?.admin)),
  };
}

// ---------- recent rides ----------

/** Recent Strava activities, each matched (by start time, within 10 minutes) to a class the rider has synced,
 *  so its graph can use Sourdough's target profile. Unmatched rides get the plain zone bands. */
export async function apiRecentRides(db: D1Database, riderId: string,
                                     acts: { id: number; name: string; start: number; secs: number; sport: string; power: boolean; hr: boolean }[]) {
  if (!acts.length) return { rides: [] };
  const lo = Math.min(...acts.map((a) => a.start)) - 600, hi = Math.max(...acts.map((a) => a.start)) + 600;
  const [[rows]] = await run(db, [
    { queries: [qb.selectFrom('completions as k').innerJoin('classes as c', 'c.class_key', 'k.class_key')
        .select(['k.ridden_at', 'c.peloton_class_id', 'c.title', 'c.length_min'])
        .where('k.rider_id', '=', riderId).where('k.ridden_at', '>=', lo).where('k.ridden_at', '<=', hi)
        .where('c.peloton_class_id', '!=', '').limit(500)],
      build: (r) => r as [{ ridden_at: number; peloton_class_id: string; title: string; length_min: number }[]] },
  ] as const);
  return { rides: acts.map((a) => {
    const m = rows.map((r) => ({ r, gap: Math.abs(r.ridden_at - a.start) })).filter((x) => x.gap <= 600)
      .sort((x, y) => x.gap - y.gap)[0]?.r;
    return { ...a, classId: m?.peloton_class_id || '', classTitle: m?.title || '', lengthMin: m?.length_min || 0 };
  }) };
}

// ---------- admin ----------

/** Whether this rider is an admin: listed by rider, or (older table) by a non-empty email. */
const adminQuery = (riderId: string) => qb.selectNoFrom(sql<number>`(
  exists (select 1 from admin_riders a where a.rider_id = ${riderId})
  or exists (select 1 from riders r join admins m on m.email = r.email where r.rider_id = ${riderId} and r.email != ''))`.as('admin'));

async function requireAdmin(db: D1Database, riderId: string) {
  const [[riders], [admin]] = await run(db, [
    { queries: [riderQuery(riderId)], build: (r) => r as [RiderRow[]] },
    { queries: [adminQuery(riderId)], build: (r) => r as [{ admin: number }[]] },
  ] as const);
  requireRider(riders[0]);
  if (!Number(admin[0]?.admin)) throw new UserError('Admins only.');
}

/** Admins only. Counts for each list, and either the 10 newest riders on one list or up to 25 whose
 *  Peloton username contains q (any case). Peloton usernames and dates only: no Strava names or tokens. */
export const ADMIN_LISTS = ['strava', 'discord', 'google', 'reddit'] as const;
export async function apiAdminList(db: D1Database, riderId: string, list: string, q: unknown, sort = 'date') {
  if (!(ADMIN_LISTS as readonly string[]).includes(list)) throw new UserError('Unknown list.');
  const text = typeof q === 'string' ? q.trim().slice(0, 40) : '';
  const like = '%' + text.replace(/[\\%_]/g, (ch) => '\\' + ch) + '%';
  // The two sources differ only in table; one shape is enough for the shared where / order below.
  const base = (list === 'strava'
    ? qb.selectFrom('strava_links as s').innerJoin('riders as r', 'r.rider_id', 's.rider_id')
        .select(['r.peloton_username as u', 's.connected_on as on'])
    : qb.selectFrom('identities as i').innerJoin('riders as r', 'r.rider_id', 'i.rider_id')
        .select(['r.peloton_username as u', 'i.added_on as on']).where('i.provider', '=', list)
  ) as unknown as SelectQueryBuilder<RpzDatabase & { r: RiderRow }, 'r', { u: string; on: string }>;
  // Which riders: the newest 10, or up to 25 matches (newest or A–Z first, by sort). Shown newest first
  // when sort is 'date' (the page's 📅 is on), otherwise A–Z.
  const byDate = sort === 'date';
  const newest = sql`coalesce(nullif(${sql.ref(list === 'strava' ? 's.connected_on' : 'i.added_on')}, ''), '0') desc`;
  const az = sql`r.peloton_username collate nocase`;
  const rowsQ = text
    ? base.where(sql<boolean>`r.peloton_username like ${like} escape '\\'`).orderBy(byDate ? newest : az).orderBy(az).limit(25)
    : base.orderBy(newest).orderBy(az).limit(10);
  const [[riders], [admin], [strava, ids], [rows]] = await run(db, [
    { queries: [riderQuery(riderId)], build: (r) => r as [RiderRow[]] },
    { queries: [adminQuery(riderId)], build: (r) => r as [{ admin: number }[]] },
    { queries: [
        qb.selectFrom('strava_links').select(sql<number>`count(*)`.as('n')),
        qb.selectFrom('identities').select(['provider', sql<number>`count(*)`.as('n')]).groupBy('provider')],
      build: (r) => r as [{ n: number }[], { provider: string; n: number }[]] },
    { queries: [rowsQ], build: (r) => r as [{ u: string; on: string }[]] },
  ] as const);
  requireRider(riders[0]);
  if (!Number(admin[0]?.admin)) throw new UserError('Admins only.');
  const counts: Record<string, number> = { strava: Number(strava[0]?.n) || 0, discord: 0, google: 0, reddit: 0 };
  for (const i of ids) if (i.provider in counts) counts[i.provider] = Number(i.n) || 0;
  const out = rows.map((r) => ({ username: r.u, on: r.on || '' }));
  if (!byDate) out.sort((a, b) => a.username.localeCompare(b.username, undefined, { sensitivity: 'base' }));
  return { counts, list, q: text, sort: byDate ? 'date' : 'name', rows: out };
}

// ---------- progress ----------

export function progressQuery(riderId: string, challengeId: string, includeRetired: boolean, includePrograms: boolean) {
  return {
    queries: [
      riderQuery(riderId),
      challengeQuery(challengeId),
      // Primary-key range on challenge_id: reads only this challenge's classes (a few hundred rows).
      qb.selectFrom('classes').selectAll().where('challenge_id', '=', challengeId).where('type', '!=', 'Other')
        .orderBy('seq').limit(5000),
      // My rides of this challenge's keys: one (class_key, rider_id) index seek per class, so the read grows with the
      // challenge, not with my history. No ORDER BY: sorting here would make SQLite walk all my rides instead.
      qb.selectFrom('completions').select(['class_key', 'ridden_at']).where('rider_id', '=', riderId)
        .where('class_key', 'in', qb.selectFrom('classes').select('class_key').where('challenge_id', '=', challengeId))
        .limit(20000),
      qb.selectFrom('manual').select('peloton_class_id').where('rider_id', '=', riderId).where('challenge_id', '=', challengeId).limit(5000),
    ],
    build: (rows: unknown[][]) => buildProgress(rows, includeRetired, includePrograms),
  } satisfies Part<unknown>;
}

function buildProgress(rows: unknown[][], includeRetired: boolean, includePrograms: boolean) {
  const [riders, chs, classes, rides, manual] = rows as [
    RiderRow[], ChallengeRow[], ClassRow[], { class_key: string; ridden_at: number }[], { peloton_class_id: string }[]];
  requireRider(riders[0]);
  rides.sort((a, b) => a.ridden_at - b.ridden_at);   // oldest first (the query reads them in class order)
  const ch = chs[0];
  if (!ch) throw new UserError('Unknown challenge.');
  const typeOrder = ch.types.split(',').map((s) => s.trim()).filter(Boolean);

  const win = countWindow(ch.count_from, ch.count_to);
  const byKey = new Map<string, number[]>();   // class key -> ride times in the window, oldest first
  const outside = new Map<string, number[]>(); // class key -> ride times outside it, newest first
  for (const r of rides) {
    const m = inWindow(win, r.ridden_at) ? byKey : outside;
    if (!m.has(r.class_key)) m.set(r.class_key, []);
    m.get(r.class_key)!.push(r.ridden_at);
  }
  outside.forEach((l) => l.reverse());
  const marked = new Set(manual.map((m) => m.peloton_class_id));

  const out: Array<{ id: string; title: string; len: number; type: string; air: number; done: boolean; retired: boolean;
    program: boolean; instructor: string; manual: boolean; week: number | null; slot: string; rodeAt: number;
    otherAt: number; rides: number; ambiguous: boolean; times: number[] }> = [];
  groupByKey(classes).forEach((members, k) => {
    const times = (byKey.get(k) || []).slice(), others = (outside.get(k) || []).slice();
    // Every ride of this title / length / air slot, in or out of the window. A rider's file can't say which
    // class a ride was when another class shares the slot (twins, Peloton program rides), so that count is ambiguous.
    const rides = times.length + others.length;
    // Their start times, newest first (at most 20), so the graph can be drawn for any of them.
    const all = times.concat(others).sort((a, b) => b - a).slice(0, 20);
    for (const m of members) {
      // Twins share a key: each takes the next ride, oldest first. A class with no twin gets its latest ride.
      const rodeAt = !times.length ? 0 : members.length === 1 ? times[times.length - 1] : times.shift()!;
      const ridden = rodeAt > 0;
      const man = !ridden && marked.has(m.peloton_class_id);
      // Ridden, but before or after the challenge's window: shown, not counted. Sent even when the class is
      // checked by hand, so unchecking it brings the ↺ back without a reload.
      const otherAt = !ridden && others.length ? others.shift()! : 0;
      out.push({
        id: m.peloton_class_id, title: m.title, len: m.length_min, type: m.type, air: m.air_epoch,
        done: ridden || man, retired: !!m.retired, program: m.source === 'Program', instructor: m.instructor || '',
        manual: man, week: m.week ?? null, slot: m.slot || '', rodeAt, otherAt,
        rides, ambiguous: members.length > 1 || m.source === 'Program', times: all,
      });
    }
  });

  const visible = out.filter((c) => (!c.retired || (includeRetired && c.done)) && (includePrograms || !c.program));
  visible.sort((a, b) => b.air - a.air);
  return {
    challenge: { id: ch.id, name: ch.name, kind: ch.kind },
    done: visible.filter((c) => c.done).length,
    total: visible.length,
    other: visible.filter((c) => !c.done && c.otherAt > 0).length,
    window: { from: ch.count_from || '', to: ch.count_to || '' },
    lengths: [...new Set(visible.map((c) => c.len))].sort((a, b) => a - b),
    types: typeOrder.filter((t) => visible.some((c) => c.type === t)),
    classes: visible,
  };
}

// ---------- buddies ----------

/**
 * My remaining classes, each with the riders who share with me and still need it too.
 * With riders selected, only classes that all of them (and I) still need are returned.
 * A rider shares with me if their visibility is Everyone, or Friends and I'm on their list.
 */
// The buddies read that grows with riders x classes (everyone's rides of a challenge's classes) is the same for every
// rider, so it's kept for 5 minutes: in this Worker's memory, and in Cloudflare's cache for other Worker instances
// at the same location. Who shares with whom (riders' visibility, friends) and my own rides and manual marks are
// always read fresh, so privacy changes and my sync show at once; only buddies' new rides can lag up to 5 minutes.
const SHARED_TTL_MS = 5 * 60 * 1000;
const sharedMem = new Map<string, { at: number; rows: unknown[][] }>();
const sharedUrl = (challengeId: string) => 'https://rpz-cache.internal/buddies/' + encodeURIComponent(challengeId);
export async function loadBuddiesShared(challengeId: string): Promise<unknown[][] | null> {
  const m = sharedMem.get(challengeId);
  if (m && Date.now() - m.at < SHARED_TTL_MS) return m.rows;
  try {
    const hit = await caches.default.match(sharedUrl(challengeId));
    if (hit) { const rows = await hit.json<unknown[][]>(); sharedMem.set(challengeId, { at: Date.now(), rows }); return rows; }
  } catch { /* no cache here (tests, previews): read from D1 */ }
  return null;
}
export async function saveBuddiesShared(challengeId: string, rows: unknown[][]) {
  sharedMem.set(challengeId, { at: Date.now(), rows });
  try {
    await caches.default.put(sharedUrl(challengeId), new Response(JSON.stringify(rows),
      { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=300' } }));
  } catch { /* memory copy still helps */ }
}
export async function clearBuddiesShared(challengeIds: string[] = []) {   // tests
  const ids = challengeIds.length ? challengeIds : [...sharedMem.keys()];
  sharedMem.clear();
  for (const id of ids) { try { await caches.default.delete(sharedUrl(id)); } catch { /* none */ } }
}

type BuddiesPart = Part<ReturnType<typeof buildBuddies>> & { fresh: unknown[][] | null };
/** Buddies for a challenge. With `shared` (from the cache) only my own rows are read. */
export function buddiesQuery(riderId: string, challengeId: string, selected: string[], includePrograms: boolean,
                             shared: unknown[][] | null = null): BuddiesPart {
  const keysOf = qb.selectFrom('classes').select('class_key').where('challenge_id', '=', challengeId);
  const sharedQueries = [
    challengeQuery(challengeId),
    qb.selectFrom('classes').selectAll().where('challenge_id', '=', challengeId).where('type', '!=', 'Other')
      .where('retired', '=', 0).orderBy('seq').limit(5000),
    // Everyone's rides of this challenge's keys, via the (class_key, rider_id) index. This is the
    // read that grows with riders x classes (cached above); see README for the arithmetic.
    qb.selectFrom('completions').select(['rider_id', 'class_key', 'ridden_at']).where('class_key', 'in', keysOf).limit(200000),
    qb.selectFrom('manual').select(['rider_id', 'peloton_class_id']).where('challenge_id', '=', challengeId).limit(50000),
  ];
  const mineQueries = [
    // Active riders, always fresh (one short table, hundreds of rows): who shares with whom must never lag.
    qb.selectFrom('riders').select(['rider_id', 'peloton_username', 'discord_name', 'visibility', 'buddy_opt_in', 'status', 'verified_on'])
      .where('status', '=', 'Active').limit(5000),
    qb.selectFrom('completions').select(['rider_id', 'class_key', 'ridden_at']).where('rider_id', '=', riderId)
      .where('class_key', 'in', keysOf).limit(20000),
    qb.selectFrom('manual').select(['rider_id', 'peloton_class_id']).where('challenge_id', '=', challengeId)
      .where('rider_id', '=', riderId).limit(5000),
    // Friends rows that touch me: my list, and the lists I'm on.
    qb.selectFrom('friends').select(['rider_id', 'friend_id'])
      .where((eb) => eb.or([eb('rider_id', '=', riderId), eb('friend_id', '=', riderId)])).limit(10000),
  ];
  const part: BuddiesPart = {
    fresh: null,
    queries: shared ? mineQueries : [...sharedQueries, ...mineQueries],
    build: (rows: unknown[][]) => {
      const sh = shared || rows.slice(0, 4), mine = rows.slice(shared ? 0 : 4);
      if (!shared) part.fresh = sh;
      const notMe = (r: unknown) => (r as { rider_id: string }).rider_id !== riderId;
      return buildBuddies([
        mine[0], sh[0], sh[1],
        (sh[2] as unknown[]).filter(notMe).concat(mine[1]),
        (sh[3] as unknown[]).filter(notMe).concat(mine[2]),
        mine[3],
      ], riderId, selected, includePrograms);
    },
  };
  return part;
}
/** Runs a buddies part alongside other parts (one round trip), using and refreshing the shared cache. */
async function withBuddies<const P extends readonly Part<unknown>[]>(db: D1Database, challengeId: string,
    make: (shared: unknown[][] | null) => { parts: P; buddies: BuddiesPart }) {
  const shared = await loadBuddiesShared(challengeId);
  const { parts, buddies } = make(shared);
  const out = await run(db, parts);
  if (!shared && buddies.fresh) await saveBuddiesShared(challengeId, buddies.fresh);
  return out;
}

function buildBuddies(rows: unknown[][], riderId: string, selected: string[], includePrograms: boolean) {
  const [riders, chs, allClasses, rides, manual, friends] = rows as [
    Pick<RiderRow, 'rider_id' | 'peloton_username' | 'discord_name' | 'visibility' | 'buddy_opt_in' | 'status' | 'verified_on'>[],
    ChallengeRow[], ClassRow[], { rider_id: string; class_key: string; ridden_at: number }[],
    { rider_id: string; peloton_class_id: string }[], { rider_id: string; friend_id: string }[]];
  const me = riders.find((r) => r.rider_id === riderId);
  if (!me) throw new UserError('Please join first.');   // inactive riders aren't in the list either
  const ch = chs[0];
  if (!ch) throw new UserError('Unknown challenge.');

  const win = countWindow(ch.count_from, ch.count_to);
  const classes = allClasses.filter((c) => includePrograms || c.source !== 'Program');
  const groups = groupByKey(classes);

  const ridesBy = new Map<string, Map<string, number>>();   // rider -> class key -> rides
  for (const r of rides) {
    if (!inWindow(win, r.ridden_at)) continue;
    if (!ridesBy.has(r.rider_id)) ridesBy.set(r.rider_id, new Map());
    const m = ridesBy.get(r.rider_id)!;
    m.set(r.class_key, (m.get(r.class_key) || 0) + 1);
  }
  const manualBy = new Map<string, Set<string>>();
  for (const m of manual) {
    if (!manualBy.has(m.rider_id)) manualBy.set(m.rider_id, new Set());
    manualBy.get(m.rider_id)!.add(m.peloton_class_id);
  }
  const doneBy = (id: string) => {
    const done = new Set<string>(manualBy.get(id) || []);
    const mine = ridesBy.get(id) || new Map<string, number>();
    groups.forEach((members, k) => members.slice(0, mine.get(k) || 0).forEach((m) => done.add(m.peloton_class_id)));
    return done;
  };

  const myList = new Set(friends.filter((f) => f.rider_id === riderId).map((f) => f.friend_id));
  const listsMe = new Set(friends.filter((f) => f.friend_id === riderId).map((f) => f.rider_id));
  const canSee = (r: typeof me) => {
    const v = visibilityOf(r);
    return v === 'Everyone' || (v === 'Friends' && listsMe.has(r.rider_id));
  };
  const others = riders.filter((r) => r.rider_id !== riderId && canSee(r));
  const othersDone = others.map((r) => ({ r, done: doneBy(r.rider_id) }));
  const myDone = doneBy(riderId);

  let list: Array<{ id: string; title: string; instructor: string; len: number; type: string; air: number;
    program: boolean; week: number | null; slot: string; buddies: string[] }> = [];
  groups.forEach((members) => members.forEach((m) => {
    if (myDone.has(m.peloton_class_id)) return;
    list.push({
      id: m.peloton_class_id, title: m.title, instructor: m.instructor, len: m.length_min, type: m.type,
      air: m.air_epoch, program: m.source === 'Program', week: m.week ?? null, slot: m.slot || '',
      buddies: othersDone.filter((o) => !o.done.has(m.peloton_class_id)).map((o) => o.r.peloton_username),
    });
  }));
  if (selected.length) list = list.filter((c) => selected.every((u) => c.buddies.includes(u)));
  list.sort((a, b) => (b.buddies.length - a.buddies.length) || (b.air - a.air));

  return {
    visibility: visibilityOf(me),
    riders: others.map((r) => ({ username: r.peloton_username, discord: r.discord_name || '', friend: myList.has(r.rider_id),
      verified: !!r.verified_on }))
      .sort((a, b) => a.username.localeCompare(b.username)),
    classes: list,
  };
}

// ---------- sync ----------

/**
 * Matches the rider's Peloton CSV (usually trimmed on the phone to recent rides) and stores new rides.
 * Two round trips: read what matching needs, then one transaction that stores the new rides and
 * reads back the profile. A ride (rider + start time) is stored once: the primary key enforces it,
 * so two syncs at the same moment can't double-count and no lock is needed.
 */
export async function apiSync(db: D1Database, riderId: string, user: User, csvText: string,
                              opts: { full?: boolean; from?: number; peloton?: PelotonAccount | null } = {}) {
  if (!csvText || csvText.length < 50) throw new UserError('That file looks empty. Pick your Peloton workouts CSV.');
  let parsed;
  try { parsed = readCsvRides(csvText, 'Your file'); } catch (e) { throw new UserError(e instanceof Error ? e.message : String(e)); }
  const active = qb.selectFrom('challenges').select('id').where('status', '=', 'Active');
  // An ordinary sync (the bookmark sends rides from a week before my newest) reads only the classes that aired
  // near the file's classes (index classes_by_air; two days either side, so a near miss is still reported) and my
  // stored rides from the file's first ride on. A big file (a full sync) reads every active class instead.
  const spans = classSpans(parsed.rides, 2 * 86400);
  const targeted = parsed.rides.length <= SYNC_TARGETED_MAX && spans.length <= 40;
  const classQueries = targeted
    // (Active challenges are picked out below: filtering them here let SQLite walk each challenge's classes instead.)
    ? spans.map(([lo, hi]) => qb.selectFrom('classes').selectAll().where('air_epoch', '>=', lo).where('air_epoch', '<=', hi).limit(5000))
    : [qb.selectFrom('classes').selectAll().where('challenge_id', 'in', active).orderBy('seq').limit(20000)];
  const times = parsed.rides.map((r) => r.riddenAt).filter((t): t is number => t !== null);
  // Rides Sync's Peloton account (absent for a workouts file): who already holds that Peloton id, and who else holds
  // its username. Unique index riders_by_peloton_id and index riders_by_username: one seek each, 0-1 rows.
  const p = opts.peloton || null;
  const verifyQueries = p ? [
    qb.selectFrom('riders').select(['rider_id', 'peloton_username']).where('peloton_user_id', '=', p.id).limit(2),
    qb.selectFrom('riders').select(['rider_id', 'peloton_username']).where(sql`peloton_username collate nocase`, '=', p.name)
      .where('rider_id', '!=', riderId).limit(1),
  ] : [];
  const fromAt = times.length ? Math.min(...times) : Number.MAX_SAFE_INTEGER;
  const rows = (await run(db, [{
    queries: [
      riderQuery(riderId),
      qb.selectFrom('challenges').selectAll().where('status', '=', 'Active').limit(100),
      qb.selectFrom('type_rules').selectAll().limit(50),
      // My stored rides from the file's first ride on (primary-key range): enough to skip ones already stored.
      qb.selectFrom('completions').select(['class_key', 'ridden_at']).where('rider_id', '=', riderId)
        .where('ridden_at', '>=', fromAt).limit(50000),
      addedSinceSyncQuery(riderId),
      ...verifyQueries,
      ...classQueries,
    ],
    build: (r) => r,
  }] as const))[0];
  const [riders, challenges, rules, before, addedSince] = rows as [RiderRow[], ChallengeRow[], { ord: number; title_contains: string; type: string }[],
    { class_key: string; ridden_at: number }[], { challenge_id: string; air_from: number }[]];
  const rider = requireRider(riders[0]);
  type Holder = Pick<RiderRow, 'rider_id' | 'peloton_username'>;
  const v = verification(rider, p, (p ? rows[5] : []) as Holder[], (p ? rows[6] : []) as Holder[]);   // throws before any write
  const seen = new Set<string>(), activeIds = new Set(challenges.map((c) => c.id));
  const classes = (rows.slice(5 + verifyQueries.length) as ClassRow[][]).flat()
    .filter((c) => { if (!activeIds.has(c.challenge_id)) return false; const k = c.challenge_id + '|' + c.peloton_class_id; if (seen.has(k)) return false; seen.add(k); return true; });

  const m = matchParsed(parsed, classes.filter((c) => !c.retired), typeClassifier(rules));
  const stored = new Set(before.map((b) => b.ridden_at));
  const added: MatchedRide[] = [];
  for (const r of m.rides) if (!stored.has(r.riddenAt)) { stored.add(r.riddenAt); added.push(r); }

  // Challenges with a class the new rides match: only these can change, so only these are counted for the report.
  const addedKeys = new Set(added.map((r) => r.key));
  const touched = challenges.filter((ch) => classes.some((c) => c.challenge_id === ch.id && addedKeys.has(c.class_key)));

  // Writes, the fresh profile, and (after the writes, in the same transaction) each touched challenge's classes
  // and my rides of them. D1 allows 100 bound values per statement, so new rides go in 25 at a time (4 values each).
  const writes: Compilable<unknown>[] = [];
  // A newer sync takes the Peloton id from the account that held it (first, so the unique index never sees two).
  if (v.takeFrom) writes.push(qb.updateTable('riders').set({ peloton_user_id: null, verified_on: null })
    .where('rider_id', '=', v.takeFrom).where('peloton_user_id', '=', p!.id));
  for (let i = 0; i < added.length; i += 25) {
    writes.push(qb.insertInto('completions')
      .values(added.slice(i, i + 25).map((r) => ({ rider_id: riderId, ridden_at: r.riddenAt, class_key: r.key, source: 'sync' })))
      .onConflict((oc) => oc.doNothing()));
  }
  // Which challenges this sync leaves owing a full sync. A full sync covers everything. An ordinary one covers rides
  // from `from` on (the app's cutoff; else the file's first ride), so a challenge whose classes added since my last
  // sync include one that aired earlier keeps (or starts) owing; the app asks only when I show that challenge.
  const activeIds2 = new Set(challenges.map((c) => c.id));
  let owed = '';
  if (!(opts.full ?? !targeted)) {   // older pages don't say: a big file is a full sync
    const from = Number.isFinite(opts.from) && Number(opts.from) > 0 ? Number(opts.from) : fromAt;
    const ids = new Set(owedList(rider.full_owed).filter((id) => activeIds2.has(id)));
    for (const a of addedSince) if (Number(a.air_from) < from) ids.add(a.challenge_id);
    owed = [...ids].sort().join(',');
  }
  writes.push(qb.updateTable('riders').set({ last_sync_on: new Date().toISOString(), full_owed: owed, ...v.set }).where('rider_id', '=', riderId));
  const counts = touched.flatMap((ch) => [
    qb.selectFrom('classes').selectAll().where('challenge_id', '=', ch.id).where('type', '!=', 'Other').limit(5000),
    // Index (class_key, rider_id): one seek per class. No ORDER BY (see progressQuery).
    qb.selectFrom('completions').select(['class_key', 'ridden_at']).where('rider_id', '=', riderId)
      .where('class_key', 'in', qb.selectFrom('classes').select('class_key').where('challenge_id', '=', ch.id)).limit(20000),
  ]);
  const [, me, tallies] = await run(db, [
    { queries: writes, build: () => null },
    meQuery(riderId, user),
    { queries: counts, build: (r) => r },
  ] as const).catch((e) => {
    // Two accounts verifying the same Peloton account at the same moment: the unique index stops the second.
    // Another account synced from this Peloton account at the same moment: the unique index stops one of them.
    if (/UNIQUE/i.test(String(e)) && /peloton_user_id/.test(String(e))) throw new UserError('Another sync from this Peloton account was saving at the same moment. Sync again.');
    throw e;
  });

  // What changed, per touched challenge, within each count window (retired and program classes included).
  const tally = (rides: { key: string; riddenAt: number }[], win: ReturnType<typeof countWindow>) => {
    const t = new Map<string, number>();
    for (const r of rides) if (inWindow(win, r.riddenAt)) t.set(r.key, (t.get(r.key) || 0) + 1);
    return t;
  };
  const newly: { id: string; challenge: string; titles: string[] }[] = [];
  const lines = [`${v.set.peloton_username || rider.peloton_username}: ${m.cycling} cycling rides in file, ${m.matched} matched` +
    (m.viaUtc ? ` (${m.viaUtc} with an export time off by 30+ min` + (m.guessed ? `, ${m.guessed} of them to classes with no known instructor` : '') + ')' : '') +
    `, ${added.length} new.`];
  const addedAt = new Set(added.map((r) => r.riddenAt));
  touched.forEach((ch, i) => {
    const chClasses = tallies[2 * i] as ClassRow[];
    const mine = (tallies[2 * i + 1] as { class_key: string; ridden_at: number }[]).map((r) => ({ key: r.class_key, riddenAt: r.ridden_at }));
    const win = countWindow(ch.count_from, ch.count_to);
    const was = tally(mine.filter((r) => !addedAt.has(r.riddenAt)), win), now = tally(mine, win);
    const titles: string[] = [];
    let done = 0, total = 0;
    groupByKey(chClasses).forEach((members, k) => {
      const x = Math.min(members.length, was.get(k) || 0), y = Math.min(members.length, now.get(k) || 0);
      members.slice(x, y).forEach((c) => titles.push(c.title));
      done += y; total += members.length;
    });
    if (titles.length) newly.push({ id: ch.id, challenge: ch.name, titles });
    lines.push(`  ${ch.id}: ${done} / ${total} done`);
  });
  if (challenges.length > touched.length) lines.push(`  ${touched.length ? 'Other challenges' : 'Challenges'}: no new rides.`);
  if (m.misses.length) {
    lines.push('  Possible misses (a challenge has a class with this title and length, but none close enough in time): ' + m.misses.length);
    m.misses.slice(0, 8).forEach((x) => lines.push('    ' + x));
    if (m.misses.length > 8) lines.push('    ...');
  }
  if (v.notice) lines.push('  ' + v.notice);
  return { report: lines.join('\n'), newly, me, verify: { status: v.status, notice: v.notice } };
}

/** The Peloton account Rides Sync read (/api/me): its user id and username. */
export interface PelotonAccount { id: string; name: string }
/**
 * What a sync from Rides Sync shows ("synced from this Peloton account"; Dec 9 design, Sean's Dec 10 answers).
 * First time: the Peloton username must match mine (case ignored); the Peloton id is stored with the date and
 * Peloton's casing of the name. Later: the same id with a new username is a rename, unless another account holds
 * that name. An id another account holds moves to this newer sync (that account loses its id and check): the id comes
 * from the browser, so refusing would let one forged sync lock the real rider out. A shared id only suggests linking;
 * linking itself needs a sign-in to both accounts. Throws (before any write) only for rides that aren't mine.
 */
export function verification(rider: RiderRow, p: PelotonAccount | null,
    idHolders: Pick<RiderRow, 'rider_id' | 'peloton_username'>[], nameHolders: Pick<RiderRow, 'rider_id' | 'peloton_username'>[]):
    { set: Partial<Pick<RiderRow, 'peloton_user_id' | 'verified_on' | 'peloton_username'>>; status: string; notice: string;
      takeFrom: string } {
  const none = { set: {}, takeFrom: '' };
  if (!p) return { ...none, status: rider.verified_on ? 'verified' : '', notice: '' };
  const sameName = p.name.toLowerCase() === rider.peloton_username.toLowerCase();
  if (rider.peloton_user_id && rider.peloton_user_id !== p.id) {
    throw new UserError(`Those rides are from Peloton account ${p.name}, not the Peloton account ${rider.peloton_username} syncs from. Nothing was synced.`);
  }
  if (!rider.peloton_user_id) {
    if (!sameName) throw new UserError(`Those rides are from Peloton account ${p.name}, but you're signed in here as ${rider.peloton_username}. Nothing was synced.`);
    const other = idHolders.find((r) => r.rider_id !== rider.rider_id);
    return { set: { peloton_user_id: p.id, verified_on: new Date().toISOString(), peloton_username: p.name }, status: 'new',
      takeFrom: other?.rider_id || '',
      notice: `Synced from Peloton account ${p.name}: your name now shows a blue check.` + (other
        ? ' Another RPZ Challenges account had synced from this Peloton account before, and it no longer shows the check. ' +
          'If both accounts are yours, sign in to one and add the other\'s sign-in from Settings ⚙ › Account to link them.'
        : '') };
  }
  if (p.name === rider.peloton_username) return { ...none, status: 'verified', notice: '' };
  if (sameName) return { set: { peloton_username: p.name }, takeFrom: '', status: 'verified', notice: '' };   // only the casing changed
  if (nameHolders.length) {
    return { ...none, status: 'kept', notice: `Your Peloton username is now ${p.name}, but another RPZ Challenges account uses that name, ` +
      `so you're still ${rider.peloton_username} here.` };
  }
  return { set: { peloton_username: p.name }, takeFrom: '', status: 'renamed', notice: `Renamed: your Peloton username is now ${p.name}, and so is your name here.` };
}

// ---------- join and settings ----------

/**
 * First visit: links the Google account to a Peloton username. If the username was synced before
 * sign-in existed (rider id 'peloton:<username>' with no email), that history is claimed.
 */
export async function apiJoin(db: D1Database, riderId: string, user: User, pelotonUsername: unknown, discordName: unknown) {
  const name = String(pelotonUsername ?? '').trim();
  if (!/^[A-Za-z0-9_.-]{2,40}$/.test(name)) throw new UserError('Enter your Peloton username exactly as it appears on your profile.');
  // Signed in with Discord: its account id fills in the Discord field for buddy posts, unless given.
  const discord = (String(discordName ?? '').trim() || (user.provider === 'discord' ? user.subject || '' : '')).slice(0, 40);
  const [[found, takenBy]] = await run(db, [{ queries: [
    qb.selectFrom('riders').selectAll()
      .where((eb) => eb.or([eb('rider_id', '=', riderId), eb(sql`peloton_username collate nocase`, '=', name)])).limit(5),
    // How the account with that username signs in, to point someone back to it.
    qb.selectFrom('identities as i').innerJoin('riders as r', 'r.rider_id', 'i.rider_id').select('i.provider')
      .where(sql`r.peloton_username collate nocase`, '=', name).limit(5),
  ], build: (rows) => rows as [RiderRow[], { provider: string }[]] }] as const);

  const writes: Compilable<unknown>[] = [];
  const mine = found.find((r) => r.rider_id === riderId);
  const sameName = found.find((r) => r.rider_id !== riderId && r.peloton_username.toLowerCase() === name.toLowerCase());
  if (mine) {
    writes.push(qb.updateTable('riders').set({ discord_name: discord }).where('rider_id', '=', riderId));
  } else if (sameName && !(sameName.rider_id.startsWith('peloton:') && !sameName.email)) {
    const ways = PROVIDERS.filter((p) => takenBy.some((t) => t.provider === p)).map(providerName);
    throw new UserError(ways.length
      ? `${sameName.peloton_username} is already registered. Sign in with ${ways.join(' or ')} to use that account; you can add ` +
        `${providerName(user.provider || 'google')} sign-in from Settings ⚙ afterwards.`
      : 'That Peloton username is already linked to another account. Contact the RedditPZ admins.');
  } else if (sameName) {   // claim pre-sign-in history
    writes.push(qb.updateTable('riders').set({ rider_id: riderId, email: '', discord_name: discord }).where('rider_id', '=', sameName.rider_id));
    writes.push(qb.updateTable('completions').set({ rider_id: riderId }).where('rider_id', '=', sameName.rider_id));
  } else {
    writes.push(qb.insertInto('riders').values({
      rider_id: riderId, email: '', peloton_username: name, discord_name: discord, buddy_opt_in: 0,
      joined_on: new Date().toISOString(), last_sync_on: null, status: 'Active', visibility: '', challenge_view: '',
    }).onConflict((oc) => oc.doNothing()));
  }
  if (user.provider && user.subject) writes.push(identityInsert(user.provider, user.subject, riderId, user.name));
  const [, me] = await run(db, [{ queries: writes, build: () => null }, meQuery(riderId, user)] as const);
  return me;
}

/** Discord ID and buddy visibility. One round trip: the update, then the fresh profile. */
export async function apiSettings(db: D1Database, riderId: string, user: User, discordName: unknown, visibility: unknown) {
  const discord = String(discordName ?? '').trim().replace(/^@+/, '').slice(0, 40);
  const vis = ['Everyone', 'Friends', 'Nobody'].includes(String(visibility)) ? String(visibility) : 'Nobody';
  const [, me] = await run(db, [{ queries: [
    qb.updateTable('riders').set({ discord_name: discord, visibility: vis, buddy_opt_in: vis !== 'Nobody' ? 1 : 0 })
      .where('rider_id', '=', riderId).where('status', '=', 'Active'),
  ], build: () => null }, meQuery(riderId, user)] as const);
  if (!me.rider) throw new UserError('Please join first.');
  return me;
}

/** Which challenges I hide from my picker (at least one must stay shown). Stores only my departures from the defaults. */
export async function apiChallengeView(db: D1Database, riderId: string, user: User, hiddenIds: unknown) {
  const hidden = new Set((Array.isArray(hiddenIds) ? hiddenIds : []).map(String));
  const [[riders, active]] = await run(db, [{ queries: [
    riderQuery(riderId), qb.selectFrom('challenges').select(['id', 'hidden_by_default']).where('status', '=', 'Active').limit(100),
  ], build: (rows) => rows as [RiderRow[], Pick<ChallengeRow, 'id' | 'hidden_by_default'>[]] }] as const);
  requireRider(riders[0]);
  if (active.length && active.every((c) => hidden.has(c.id))) throw new UserError('Keep at least one challenge.');
  const tokens: string[] = [];
  for (const c of active) {
    const hide = hidden.has(c.id);
    if (hide && !c.hidden_by_default) tokens.push('-' + c.id);
    if (!hide && c.hidden_by_default) tokens.push('+' + c.id);
  }
  const [, me] = await run(db, [{ queries: [
    qb.updateTable('riders').set({ challenge_view: tokens.join(',') }).where('rider_id', '=', riderId),
  ], build: () => null }, meQuery(riderId, user)] as const);
  return me;
}

/** Adds or removes my manual (gray) check on one class of a challenge. */
export async function apiToggleManual(db: D1Database, riderId: string, challengeId: string, classId: string) {
  const [[riders, cls, existing]] = await run(db, [{ queries: [
    riderQuery(riderId),
    qb.selectFrom('classes').select('peloton_class_id').where('challenge_id', '=', challengeId).where('peloton_class_id', '=', classId),
    qb.selectFrom('manual').select('peloton_class_id')
      .where('rider_id', '=', riderId).where('challenge_id', '=', challengeId).where('peloton_class_id', '=', classId),
  ], build: (rows) => rows as [RiderRow[], unknown[], unknown[]] }] as const);
  requireRider(riders[0]);
  if (!cls.length) throw new UserError('Unknown class.');
  const key = { rider_id: riderId, challenge_id: challengeId, peloton_class_id: classId };
  if (existing.length) {
    await run(db, [{ queries: [qb.deleteFrom('manual').where('rider_id', '=', riderId).where('challenge_id', '=', challengeId)
      .where('peloton_class_id', '=', classId)], build: () => null }] as const);
    return { manual: false };
  }
  await run(db, [{ queries: [qb.insertInto('manual').values({ ...key, added_on: new Date().toISOString() }).onConflict((oc) => oc.doNothing())],
    build: () => null }] as const);
  return { manual: true };
}

// ---------- group rides ----------
// A weekly group ride on the current program's class for that day: the Saturday ride starts at 9:59 AM
// Central. Add an entry here for another (an early-bird ride: same day, an earlier time).
export const GROUP_RIDES: Record<string, { label: string; weekday: number; slot: string; hour: number; minute: number }> = {
  sat: { label: 'Saturday ride', weekday: 6, slot: 'Sat', hour: 9, minute: 59 },
};
const RIDE_OPEN_AFTER_START = 3 * 3600;   // the card stays on this ride until 3 hours after the start

/** Which ride is next (or under way) at `now`: its local date, start and id. */
export function nextGroupRide(key: string, now: number) {
  const def = GROUP_RIDES[key];
  if (!def) throw new UserError('Unknown group ride.');
  const today = new Date((now + tzOffset(now, RPZ_TZ)) * 1000).toISOString().slice(0, 10);
  const dow = new Date(today + 'T00:00:00Z').getUTCDay();
  let ymd = addDays(today, (def.weekday - dow + 7) % 7);
  const startOf = (d: string) => (dayStart(d) as number) + def.hour * 3600 + def.minute * 60;
  if (now >= startOf(ymd) + RIDE_OPEN_AFTER_START) ymd = addDays(ymd, 7);
  return { key, id: key + '-' + ymd, date: ymd, startsAt: startOf(ymd), label: def.label, slot: def.slot };
}

interface RsvpRow { rider_id: string; status: string; peloton_username: string; verified_on: string | null }
function groupRideParts(riderId: string, ride: ReturnType<typeof nextGroupRide>) {
  return {
    queries: [
      // Programs whose count window covers the ride's day, with their class for that slot (challenges first: CROSS JOIN).
      qb.selectFrom('challenges as ch').crossJoin('classes as c').whereRef('c.challenge_id', '=', 'ch.id')
        .select(['ch.id as challenge_id', 'ch.name', 'ch.count_to', 'c.peloton_class_id', 'c.class_key', 'c.title', 'c.instructor',
                 'c.length_min', 'c.type', 'c.week'])
        .where('ch.kind', '=', 'Program').where('ch.status', '=', 'Active')
        .where('ch.count_from', '<=', ride.date).where('ch.count_to', '>=', ride.date).where('c.slot', '=', ride.slot),
      qb.selectFrom('challenges as ch').crossJoin('classes as c').whereRef('c.challenge_id', '=', 'ch.id')
        .select(['c.challenge_id', sql<number>`max(c.week)`.as('weeks')])
        .where('ch.kind', '=', 'Program').where('ch.status', '=', 'Active')
        .where('ch.count_from', '<=', ride.date).where('ch.count_to', '>=', ride.date).groupBy('c.challenge_id'),
      qb.selectFrom('group_rsvps as g').innerJoin('riders as r', 'r.rider_id', 'g.rider_id')
        .select(['g.rider_id', 'g.status', 'r.peloton_username', 'r.verified_on']).where('g.event_id', '=', ride.id).orderBy('g.updated_on'),
      // Only my rides of the candidate classes (a handful of rows, not my whole history).
      qb.selectFrom('completions').select('class_key').where('rider_id', '=', riderId)
        .where('class_key', 'in', qb.selectFrom('challenges as ch').crossJoin('classes as c').whereRef('c.challenge_id', '=', 'ch.id').select('c.class_key')
          .where('ch.kind', '=', 'Program').where('ch.count_from', '<=', ride.date).where('ch.count_to', '>=', ride.date)
          .where('c.slot', '=', ride.slot)),
    ],
    build: (rows: unknown[][]) => {
      const [cls, weeks, rsvps, mine] = rows as [
        { challenge_id: string; name: string; count_to: string; peloton_class_id: string; class_key: string; title: string;
          instructor: string; length_min: number; type: string; week: number }[],
        { challenge_id: string; weeks: number }[], RsvpRow[], { class_key: string }[]];
      // The program's week for the ride's day; the newest program wins if two overlap.
      let pick: (typeof cls)[number] | null = null, pickWeek1 = '';
      for (const c of cls) {
        const week1 = programWeek1(c.count_to, Number(weeks.find((w) => w.challenge_id === c.challenge_id)?.weeks) || 0);
        if (!week1) continue;
        const week = Math.floor(((dayStart(ride.date) as number) - (dayStart(week1) as number)) / (7 * 86400) + 0.01) + 1;
        if (c.week === week && week1 > pickWeek1) { pick = c; pickWeek1 = week1; }
      }
      const done = !!pick && mine.some((m) => m.class_key === pick!.class_key);
      return {
        ride: { id: ride.id, key: ride.key, label: ride.label, date: ride.date, startsAt: ride.startsAt },
        program: pick ? { id: pick.challenge_id, name: pick.name, week: pick.week } : null,
        class: pick ? { id: pick.peloton_class_id, title: pick.title, instructor: pick.instructor, len: pick.length_min,
                        type: pick.type, done } : null,
        rsvps: rsvps.filter((r) => r.status !== 'out').map((r) => ({ name: r.peloton_username, status: r.status, verified: !!r.verified_on })),
        out: rsvps.filter((r) => r.status === 'out').length,
        mine: rsvps.find((r) => r.rider_id === riderId)?.status || '',
        now: Date.now(),
      };
    },
  };
}
export async function apiGroupRide(db: D1Database, riderId: string, key: string, now = Math.floor(Date.now() / 1000)) {
  const ride = nextGroupRide(key, now);
  const [[riders], data] = await run(db, [
    { queries: [riderQuery(riderId)], build: (rows) => rows as [RiderRow[]] },
    groupRideParts(riderId, ride),
  ] as const);
  requireRider(riders[0]);
  return data;
}
/** In / maybe / out for the current ride only; '' takes the answer back. */
export async function apiGroupRsvp(db: D1Database, riderId: string, key: string, eventId: string, status: string,
                                   now = Math.floor(Date.now() / 1000)) {
  const ride = nextGroupRide(key, now);
  if (eventId !== ride.id) throw new UserError('That ride is over. Refresh for the next one.');
  if (!['in', 'maybe', 'out', ''].includes(status)) throw new UserError('Pick In, Maybe or Out.');
  await requireRiderById(db, riderId);
  const write = status
    ? qb.insertInto('group_rsvps').values({ event_id: ride.id, rider_id: riderId, status, updated_on: new Date(now * 1000).toISOString() })
        .onConflict((oc) => oc.columns(['event_id', 'rider_id']).doUpdateSet({ status, updated_on: new Date(now * 1000).toISOString() }))
    : qb.deleteFrom('group_rsvps').where('event_id', '=', ride.id).where('rider_id', '=', riderId);
  const [, data] = await run(db, [{ queries: [write], build: () => null }, groupRideParts(riderId, ride)] as const);
  return data;
}

// ---------- friends ----------

/** Riders sharing with Everyone whose username contains q, plus an exact username match for anyone. */
export async function apiFriendSearch(db: D1Database, riderId: string, q: unknown) {
  const query = String(q ?? '').trim().toLowerCase();
  if (query.length < 2) return { results: [] as string[], verified: [] as string[] };
  const like = '%' + query.replace(/[\\%_]/g, (ch) => '\\' + ch) + '%';
  const [[riders, results]] = await run(db, [{ queries: [
    riderQuery(riderId),
    // The riders table is short and grows slowly (hundreds of rows); a LIKE scan of it is the
    // documented exception, bounded by LIMIT.
    qb.selectFrom('riders as r').select(['r.peloton_username', 'r.verified_on'])
      .where('r.status', '=', 'Active').where('r.rider_id', '!=', riderId)
      .where((eb) => eb.not(eb.exists(eb.selectFrom('friends as f').select('f.friend_id')
        .whereRef('f.friend_id', '=', 'r.rider_id').where('f.rider_id', '=', riderId))))
      .where((eb) => eb.or([
        eb(sql`lower(r.peloton_username)`, '=', query),
        eb.and([
          eb.or([eb('r.visibility', '=', 'Everyone'), eb.and([eb('r.visibility', '=', ''), eb('r.buddy_opt_in', '=', 1)])]),
          eb(sql`lower(r.peloton_username)`, 'like', sql`${like} escape '\\'`),
        ]),
      ]))
      .orderBy(sql`lower(r.peloton_username)`).limit(20),
  ], build: (rows) => rows as [RiderRow[], { peloton_username: string; verified_on: string | null }[]] }] as const);
  requireRider(riders[0]);
  // Names stay plain strings (older pages); the verified ones are listed beside them.
  return { results: results.map((r) => r.peloton_username), verified: results.filter((r) => r.verified_on).map((r) => r.peloton_username) };
}

/** Adds a rider to my friends list by Peloton username. One round trip: look up, insert, read the list. */
export async function apiFriendAdd(db: D1Database, riderId: string, username: unknown) {
  const name = String(username ?? '').trim();
  const [[riders, target, , friends]] = await run(db, [{ queries: [
    riderQuery(riderId),
    qb.selectFrom('riders').select('rider_id').where('status', '=', 'Active').where(sql`peloton_username collate nocase`, '=', name).limit(1),
    qb.insertInto('friends').columns(['rider_id', 'friend_id', 'added_on'])
      .expression(qb.selectFrom('riders').select([sql<string>`${riderId}`.as('rider_id'), 'rider_id as friend_id', sql<string>`${new Date().toISOString()}`.as('added_on')])
        .where('status', '=', 'Active').where(sql`peloton_username collate nocase`, '=', name).where('rider_id', '!=', riderId)
        .where(sql<boolean>`exists (select 1 from riders me where me.rider_id = ${riderId} and me.status = 'Active')`).limit(1))
      .onConflict((oc) => oc.doNothing()),
    friendsQuery(riderId),
  ], build: (rows) => rows as [RiderRow[], { rider_id: string }[], unknown[], FriendListRow[]] }] as const);
  requireRider(riders[0]);
  if (!target.length) throw new UserError('No rider with that Peloton username.');
  if (target[0].rider_id === riderId) throw new UserError("That's you!");
  return { friends: buildFriends(friends) };
}

export async function apiFriendRemove(db: D1Database, riderId: string, username: unknown) {
  const name = String(username ?? '').trim();
  const [[riders, , friends]] = await run(db, [{ queries: [
    riderQuery(riderId),
    qb.deleteFrom('friends').where('rider_id', '=', riderId)
      .where('friend_id', 'in', qb.selectFrom('riders').select('rider_id').where(sql`peloton_username collate nocase`, '=', name)),
    friendsQuery(riderId),
  ], build: (rows) => rows as [RiderRow[], unknown[], FriendListRow[]] }] as const);
  requireRider(riders[0]);
  return { friends: buildFriends(friends) };
}

// ---------- ride graph image ----------

/** Sourdough's ride graph PNG, passed through because his image site doesn't allow other sites to read it. */
export async function apiImage(classId: string, fetcher: typeof fetch = fetch) {
  const res = await fetcher(`https://cdn.sourdoughrides.com/${classId}/full_graph_png.png`);
  if (!res.ok) throw new UserError('No graph for that class.');
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > 2_000_000) throw new UserError('That graph is too big.');
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { png: btoa(bin) };
}

// ---------- Strava helpers ----------

async function riderAndStrava(db: D1Database, riderId: string): Promise<[RiderRow | undefined, StravaLink | undefined]> {
  const [[r, l]] = await run(db, [{ queries: [riderQuery(riderId), stravaLinkQuery(riderId)],
    build: (rows) => [(rows[0] as RiderRow[])[0], (rows[1] as StravaLink[])[0]] as [RiderRow | undefined, StravaLink | undefined] }] as const);
  return [r, l];
}
async function requireRiderById(db: D1Database, riderId: string) {
  const [[r]] = await run(db, [{ queries: [riderQuery(riderId)], build: (rows) => rows[0] as RiderRow[] }] as const);
  return requireRider(r);
}

// ---------- sign-in methods ----------

export const providerName = (p: string) => ({ discord: 'Discord', reddit: 'Reddit', google: 'Google' } as Record<string, string>)[p] || p;
const identityInsert = (provider: string, subject: string, riderId: string, name: string) =>
  qb.insertInto('identities').values({ provider, subject, rider_id: riderId, name: name.slice(0, 60), added_on: new Date().toISOString() })
    .onConflict((oc) => oc.doNothing());
const identityQuery = (provider: string, subject: string) =>
  qb.selectFrom('identities').select('rider_id').where('provider', '=', provider).where('subject', '=', subject);

/** Proves a sign-in with a provider: Google's ID token, or Discord's one-time code. */
async function proveIdentity(env: RpzEnv, req: Record<string, unknown>, verify: Verify, fetcher: typeof fetch) {
  const provider = String(req.provider || '');
  if (provider === 'google') {
    const u = await verify(req.idToken, env.GOOGLE_CLIENT_ID);
    return { provider: 'google' as Provider, subject: u.sub, name: u.name || '' };
  }
  if (provider === 'discord') {
    const d = await discordIdentity(String(req.code), env, fetcher);
    return { provider: 'discord' as Provider, subject: d.subject, name: d.name };
  }
  throw new UserError('That sign-in method is not available yet.');
}

/** Sign in: the account this identity belongs to (or a new one, by its own id), plus a session. */
export async function apiSignin(db: D1Database, env: RpzEnv, req: Record<string, unknown>, verify: Verify, fetcher: typeof fetch) {
  const id = await proveIdentity(env, req, verify, fetcher);
  const [[known]] = await run(db, [{ queries: [identityQuery(id.provider, id.subject)],
    build: (rows) => rows[0] as { rider_id: string }[] }] as const);
  const who: Who = { ...id, riderId: known?.rider_id || `${id.provider}:${id.subject}` };
  return { session: await signSession(who, env.SESSION_SECRET), who };
}

/** Adds another sign-in method to my account; refuses one that already belongs to someone else. */
export async function apiLink(db: D1Database, env: RpzEnv, who: Who, req: Record<string, unknown>, verify: Verify, fetcher: typeof fetch) {
  const id = await proveIdentity(env, req, verify, fetcher);
  const [[riders, owner]] = await run(db, [{ queries: [
    riderQuery(who.riderId), identityQuery(id.provider, id.subject),
    qb.selectFrom('identities as i').innerJoin('riders as r', 'r.rider_id', 'i.rider_id').select('r.peloton_username')
      .where('i.provider', '=', id.provider).where('i.subject', '=', id.subject),
  ], build: (rows) => [rows[0], rows[2]] as [RiderRow[], { peloton_username: string }[]] }] as const);
  requireRider(riders[0]);
  if (owner[0] && owner[0].peloton_username.toLowerCase() !== riders[0].peloton_username.toLowerCase()) {
    throw new UserError(`That ${providerName(id.provider)} account already signs in to another RedditPZ account (${owner[0].peloton_username}).`);
  }
  const [, me] = await run(db, [{ queries: [identityInsert(id.provider, id.subject, who.riderId, id.name),
    // Discord linked and no Discord name yet: use the account id for buddy posts.
    ...(id.provider === 'discord' ? [qb.updateTable('riders').set({ discord_name: id.subject })
      .where('rider_id', '=', who.riderId).where('discord_name', '=', '')] : [])],
    build: () => null }, meQuery(who.riderId, who)] as const);
  return me;
}

/** Removes a sign-in method, keeping at least one. */
export async function apiUnlink(db: D1Database, who: Who, provider: unknown) {
  const p = String(provider || '');
  const [ids] = await run(db, [{ queries: [qb.selectFrom('identities').select(['provider', 'subject']).where('rider_id', '=', who.riderId).limit(10)],
    build: (rows) => rows[0] as { provider: string; subject: string }[] }] as const);
  if (!ids.some((i) => i.provider === p)) throw new UserError('That sign-in method is not on your account.');
  if (ids.length < 2) throw new UserError('Keep at least one way to sign in.');
  const [, me] = await run(db, [{ queries: [qb.deleteFrom('identities').where('rider_id', '=', who.riderId).where('provider', '=', p)],
    build: () => null }, meQuery(who.riderId, who)] as const);
  return me;
}

// ---------- the calls ----------

export const apiMe = (db: D1Database, riderId: string, user: User) =>
  run(db, [meQuery(riderId, user)] as const).then(([me]) => me);
export const apiProgress = (db: D1Database, riderId: string, challengeId: string, includeRetired: boolean, includePrograms: boolean) =>
  run(db, [progressQuery(riderId, challengeId, includeRetired, includePrograms)] as const).then(([p]) => p);
export const apiBuddies = (db: D1Database, riderId: string, challengeId: string, selected: string[], includePrograms: boolean) =>
  withBuddies(db, challengeId, (shared) => {
    const buddies = buddiesQuery(riderId, challengeId, selected, includePrograms, shared);
    return { parts: [buddies] as const, buddies };
  }).then(([b]) => b);

/**
 * Startup: profile, plus progress and buddies for the challenge the page will show first, in one
 * round trip when the page's remembered challenge is still shown (the usual case); otherwise a
 * second trip for the first shown challenge.
 */
export async function apiBoot(db: D1Database, riderId: string, user: User, wanted: string | null) {
  const guess = wanted && ID_RE.test(wanted) ? wanted : null;
  if (guess) {
    const [me, progress, buddies] = await withBuddies(db, guess, (shared) => {
      const b = buddiesQuery(riderId, guess, [], true, shared);
      return { parts: [meQuery(riderId, user), softly(progressQuery(riderId, guess, true, true)), softly(b)] as const, buddies: b };
    });
    if (!me.rider) return { me };
    if (shownIds(me).includes(guess) && progress && buddies) return { me, challengeId: guess, progress, buddies };
    return bootFor(db, riderId, me);
  }
  const me = await apiMe(db, riderId, user);
  return me.rider ? bootFor(db, riderId, me) : { me };
}
function shownIds(me: ReturnType<typeof buildMe>): string[] {
  const shown = me.challenges.filter((c) => !c.hidden);
  return (shown.length ? shown : me.challenges).map((c) => c.id);
}
async function bootFor(db: D1Database, riderId: string, me: ReturnType<typeof buildMe>) {
  const id = shownIds(me)[0];
  if (!id) return { me };
  const [progress, buddies] = await withBuddies(db, id, (shared) => {
    const b = buddiesQuery(riderId, id, [], true, shared);
    return { parts: [progressQuery(riderId, id, true, true), b] as const, buddies: b };
  });
  return { me, challengeId: id, progress, buddies };
}
/** A part whose build returns null instead of throwing (e.g. a remembered challenge that's gone). */
function softly<T>(p: Part<T>): Part<T | null> {
  return { queries: p.queries, build: (rows) => { try { return p.build(rows); } catch (e) { if (e instanceof UserError) return null; throw e; } } };
}

// ---------- the route ----------

export function rpzApi(verify: Verify = verifyGoogleIdToken, fetcher: typeof fetch = fetch) {
  const app = new Hono<{ Bindings: RpzEnv }>();

  app.use('*', async (c, next) => {
    if (c.env.RPZ_ENABLED !== 'true') return c.notFound();
    const origin = c.req.header('origin') || '';
    const allowed = (c.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).includes(origin);
    if (c.req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: allowed ? {
        'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST',
        'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin',
      } : {} });
    }
    await next();
    c.res.headers.set('Cache-Control', 'no-store');   // per-rider data: never cached
    if (allowed) { c.res.headers.set('Access-Control-Allow-Origin', origin); c.res.headers.set('Vary', 'Origin'); }
  });

  // Rides Sync (on Peloton's own site) asks whether to read power for this Peloton username: yes or no only.
  app.get('/power-on', async (c) => {
    const ans = await powerOnFor(c.env.RPZ_DB, String(c.req.query('u') || ''), String(c.req.query('pid') || ''));
    c.header('Access-Control-Allow-Origin', 'https://members.onepeloton.com');
    return c.json(ans);
  });

  app.post('/', async (c) => {
    const t0 = Date.now();
    const meter: Meter = { trips: 0, read: 0, written: 0 };
    let req: Record<string, unknown>;
    try { req = await c.req.json(); } catch { return c.json({ ok: false, error: 'Bad request.' }, 400); }
    const action = String(req.action || '');
    // Bad input gets a 400 before any database work.
    if (!ACTIONS.has(action)) return c.json({ ok: false, error: 'Unknown request.' }, 400);
    const challengeId = String(req.challengeId || '');
    if (['progress', 'buddies', 'toggleManual'].includes(action) && !ID_RE.test(challengeId)) {
      return c.json({ ok: false, error: 'Bad challenge.' }, 400);
    }
    if ((action === 'toggleManual' && !CLASS_RE.test(String(req.classId || ''))) ||
        (action === 'image' && !CLASS_RE.test(String(req.id || '')))) {
      return c.json({ ok: false, error: 'Unknown class.' }, 400);
    }
    if (['friendSearch', 'friendAdd', 'friendRemove'].includes(action) &&
        String(req.q ?? req.username ?? '').length > 40) {
      return c.json({ ok: false, error: 'Too long.' }, 400);
    }
    if (action === 'savePower' && (!Array.isArray(req.traces) || JSON.stringify(req.traces).length > 1024 * 1024)) {
      return c.json({ ok: false, error: 'That ride data is damaged.' }, 400);
    }
    if (action === 'powerTrace' && !CLASS_RE.test(String(req.workoutId || ''))) {
      return c.json({ ok: false, error: 'Unknown ride.' }, 400);
    }
    if (action === 'sync' && (typeof req.csvText !== 'string' || req.csvText.length > MAX_CSV)) {
      return c.json({ ok: false, error: 'That file is too big or not a CSV.' }, 400);
    }
    // Rides Sync's Peloton account comes as a pair, or not at all (a workouts file).
    if (action === 'sync' && (req.pelotonUserId !== undefined || req.pelotonUsername !== undefined) &&
        !(PELOTON_ID_RE.test(String(req.pelotonUserId ?? '')) && USERNAME_RE.test(String(req.pelotonUsername ?? '')))) {
      return c.json({ ok: false, error: 'That Peloton link is damaged. Tap Rides Sync on Peloton again.' }, 400);
    }
    const selected = Array.isArray(req.buddies) ? req.buddies.map(String) : (req.buddy ? [String(req.buddy)] : []);
    if (selected.length > 50 || !selected.every((u) => USERNAME_RE.test(u))) {
      return c.json({ ok: false, error: 'Bad rider list.' }, 400);
    }
    if (['signin', 'link'].includes(action) && !(
        (req.provider === 'google' && typeof req.idToken === 'string' && req.idToken.length < 4096) ||
        (req.provider === 'discord' && /^[A-Za-z0-9]{10,100}$/.test(String(req.code || ''))))) {
      return c.json({ ok: false, error: 'Bad sign-in.' }, 400);
    }
    const tally: Tally = { action, rider: '', trips: 0, read: 0, written: 0, ms: 0, error: false };
    try {
      const db = metered(c.env.RPZ_DB, meter);
      if (action === 'signin') {
        const { session, who } = await apiSignin(db, c.env, req, verify, fetcher);
        tally.rider = who.riderId;
        const boot = await apiBoot(db, who.riderId, who, challengeId || null);
        return c.json({ ok: true, data: { session, ...boot }, ms: Date.now() - t0, d1: meter });
      }
      // A RedditPZ session ("rpz1."), or (older pages) a Google ID token.
      const token = String(req.token || '');
      let user: Who;
      if (token.startsWith('rpz1.')) user = await verifySession(token, c.env.SESSION_SECRET);
      else {
        const g = await verify(req.token, c.env.GOOGLE_CLIENT_ID);
        user = { provider: 'google', subject: g.sub, name: g.name, riderId: 'google:' + g.sub };
      }
      const authMs = Date.now() - t0;
      const riderId = user.riderId;
      tally.rider = riderId;
      const programs = req.includePrograms !== false;
      let data: unknown;
      switch (action) {
        case 'boot': data = await apiBoot(db, riderId, user, challengeId || null);
          // Each visit renews the session, so riders who keep using the app stay signed in.
          if (token.startsWith('rpz1.')) data = { session: await signSession(user, c.env.SESSION_SECRET), ...(data as object) };
          break;
        case 'link': data = await apiLink(db, c.env, user, req, verify, fetcher); break;
        case 'unlink': data = await apiUnlink(db, user, req.provider); break;
        case 'me': data = await apiMe(db, riderId, user); break;
        case 'progress': data = await apiProgress(db, riderId, challengeId, !!req.includeRetired, programs); break;
        case 'buddies': data = await apiBuddies(db, riderId, challengeId, selected, programs); break;
        case 'sync': data = await apiSync(db, riderId, user, req.csvText as string,
          { full: req.full === undefined ? undefined : req.full === true, from: Number(req.from) || 0,
            peloton: req.pelotonUserId ? { id: String(req.pelotonUserId), name: String(req.pelotonUsername) } : null }); break;
        case 'join': data = await apiJoin(db, riderId, user, req.pelotonUsername, req.discordName); break;
        case 'settings': data = await apiSettings(db, riderId, user, req.discordName,
          req.visibility || (req.buddyOptIn ? 'Everyone' : 'Nobody')); break;
        case 'challengeView': data = await apiChallengeView(db, riderId, user, req.hidden); break;
        case 'toggleManual': data = await apiToggleManual(db, riderId, challengeId, String(req.classId)); break;
        case 'friendSearch': data = await apiFriendSearch(db, riderId, req.q); break;
        case 'friendAdd': data = await apiFriendAdd(db, riderId, req.username); break;
        case 'friendRemove': data = await apiFriendRemove(db, riderId, req.username); break;
        case 'image': data = await apiImage(String(req.id)); break;
        case 'groupRide': data = await apiGroupRide(db, riderId, String(req.key || 'sat')); break;
        case 'groupRsvp': data = await apiGroupRsvp(db, riderId, String(req.key || 'sat'), String(req.eventId || ''), String(req.status || '')); break;
        case 'adminList': data = await apiAdminList(db, riderId, String(req.list || 'strava'), req.q, req.sort === 'name' ? 'name' : 'date'); break;
        case 'stravaConnect': {
          if (typeof req.code !== 'string' || !/^[A-Za-z0-9]{10,100}$/.test(req.code)) throw new UserError('Missing Strava code.');
          await requireRiderById(db, riderId);
          await stravaConnect(db, c.env, riderId, req.code);
          data = await apiMe(db, riderId, user);
          break;
        }
        case 'stravaDisconnect': {
          const [rider, link] = await riderAndStrava(db, riderId);
          requireRider(rider);
          await stravaDisconnect(db, link);
          data = await apiMe(db, riderId, user);
          break;
        }
        case 'feedback': {
          const rider = await requireRiderById(db, riderId);
          data = await sendFeedback(db, riderId, rider.peloton_username, req.message, req.context, c.env.FEEDBACK_WEBHOOK, fetcher);
          break;
        }
        case 'adminFeedback':
          await requireAdmin(db, riderId);
          data = await listFeedback(db);
          break;
        case 'adminFeedbackDelete':
          await requireAdmin(db, riderId);
          data = await deleteFeedback(db, req.id);
          break;
        case 'adminUsage':
          await requireAdmin(db, riderId);
          data = await usageReport(c.env.RPZ_DB);
          break;
        case 'adminCfImport':
          await requireAdmin(db, riderId);
          try { await importCloudflare(c.env, fetcher); } catch (e) {
            const m = e instanceof Error ? e.message : String(e);
            throw new UserError(m === 'NO_TOKEN' ? 'Add the Cloudflare analytics token first (Worker secret CF_ANALYTICS_TOKEN).'
              : 'Cloudflare analytics: ' + m.replace(/^CF_/, ''));
          }
          data = await usageReport(c.env.RPZ_DB);
          break;
        case 'powerSave': {
          const [rider] = await riderAndStrava(db, riderId);
          requireRider(rider);
          await setPowerSave(db, riderId, req.on === true);
          data = await apiMe(db, riderId, user);
          break;
        }
        case 'savePower': data = await savePower(db, riderId, req.traces); break;
        case 'powerTrace': {   // the stored traces go out as they are, spliced into the reply (no parse, no expand)
          const body = await powerTraceJson(db, riderId, String(req.workoutId));
          return c.body(`{"ok":true,"data":${body},"ms":${Date.now() - t0}}`, 200, { 'Content-Type': 'application/json' });
        }
        case 'recentRides': {
          const [rider, link] = await riderAndStrava(db, riderId);
          requireRider(rider);
          data = await apiRecentRides(db, riderId, await stravaRecent(db, c.env, link, Number(req.page) || 1));
          break;
        }
        case 'rideTraces': {
          const [rider, link] = await riderAndStrava(db, riderId);
          requireRider(rider);
          data = await stravaActivity(db, c.env, link, Number(req.id) || 0, Math.min(240, Number(req.lengthMin) || 0));
          break;
        }
        case 'power': {
          const [rider, link] = await riderAndStrava(db, riderId);
          requireRider(rider);
          data = await stravaPower(db, c.env, link, Number(req.rodeAt) || 0, Math.min(240, Number(req.lengthMin) || 0));
          break;
        }
      }
      return c.json({ ok: true, data, ms: Date.now() - t0, authMs, d1: meter });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      tally.error = true;
      const known = err instanceof UserError || /^(SIGNIN_|Please sign in)/.test(msg);
      if (!known) console.error('rpz api', action, msg);   // log errors only, never successes
      return c.json({ ok: false, error: known ? msg : 'Something went wrong.', ms: Date.now() - t0 });
    } finally {
      // Cost report: this request's D1 work, added to today's tally after the response goes out.
      Object.assign(tally, { trips: meter.trips, read: meter.read, written: meter.written, ms: Date.now() - t0 });
      const p = recordUsage(c.env.RPZ_DB, tally).catch((e) => console.error('rpz usage', String(e)));
      try { c.executionCtx.waitUntil(p); } catch { /* no execution context (tests): let it finish on its own */ }
    }
  });

  return app;
}
