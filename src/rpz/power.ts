/**
 * Saved Peloton power: a rider can choose (Settings, off by default) to keep the power, cadence and heart rate of
 * their last 5 rides. Rides Sync reads them from Peloton in the rider's own browser and the app hands them here;
 * Graph ⚡ then draws them over the class graph without Strava. Only the rider can read their own traces.
 */
import { UserError } from './errors';

export const KEEP = 5;                    // rides kept per rider
const HEX32 = /^[0-9a-f]{32}$/;
const MAX_SECS = 4 * 3600;                // a trace covers at most 4 hours

export interface TraceIn { w: string; c?: string; at: number; ftp?: number; s?: number; p?: number[]; h?: number[]; r?: number[];
  t?: string; m?: number }   // t: class title, m: class length in minutes
export interface TraceRow { workout_id: string; class_id: string; ridden_at: number; ftp: number; step: number;
  watts: string; heartrate: string; cadence: string; title: string; length_min: number }

/** The rider's saved rides, newest first: what `me` lists (no traces, just which rides). */
export type SavedRow = { workout_id: string; class_id: string; ridden_at: number; title?: string; length_min?: number };
export const savedList = (rows: SavedRow[]) =>
  rows.map((r) => ({ w: r.workout_id, c: r.class_id, at: Number(r.ridden_at), t: r.title || '', m: Number(r.length_min) || 0 }));

function cleanSeries(v: unknown, step: number, max: number): number[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > Math.ceil(MAX_SECS / step) + 1) throw new UserError('That ride data is damaged.');
  return v.map((x) => {
    const n = Number(x);
    return Number.isFinite(n) ? Math.max(0, Math.min(max, Math.round(n))) : 0;
  });
}

/** Checks the traces the app sent (from the bookmarklet) and turns them into rows. Throws on anything malformed. */
export function cleanTraces(input: unknown, now: number): TraceRow[] {
  if (!Array.isArray(input) || input.length > KEEP * 2) throw new UserError('That ride data is damaged.');
  return input.map((t: TraceIn) => {
    if (!t || typeof t !== 'object' || !HEX32.test(String(t.w || ''))) throw new UserError('That ride data is damaged.');
    const at = Math.round(Number(t.at));
    if (!(at > 1_300_000_000 && at < now + 86400)) throw new UserError('That ride data is damaged.');
    const step = Math.max(1, Math.min(10, Math.round(Number(t.s) || 5)));
    const watts = cleanSeries(t.p, step, 3000), heartrate = cleanSeries(t.h, step, 250), cadence = cleanSeries(t.r, step, 250);
    return {
      workout_id: String(t.w), class_id: HEX32.test(String(t.c || '')) ? String(t.c) : '', ridden_at: at,
      ftp: Math.max(0, Math.min(1000, Math.round(Number(t.ftp) || 0))), step,
      watts: JSON.stringify(watts), heartrate: JSON.stringify(heartrate), cadence: JSON.stringify(cadence),
      title: String(t.t ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200),
      length_min: Math.max(0, Math.min(240, Math.round(Number(t.m) || 0))),
    };
  });
}

/** Turn saving on or off. Off deletes every saved ride at once. */
export async function setPowerSave(db: D1Database, riderId: string, on: boolean) {
  const stmts = [db.prepare("update riders set power_save = ? where rider_id = ? and status = 'Active'").bind(on ? 1 : 0, riderId)];
  if (!on) stmts.push(db.prepare('delete from power_traces where rider_id = ?').bind(riderId));
  await db.batch(stmts);
}

/** Save rides (only when the rider has saving on), keep the newest 5, and return the saved list. */
export async function savePower(db: D1Database, riderId: string, input: unknown, now = Math.floor(Date.now() / 1000)) {
  const rows = cleanTraces(input, now);
  const [chk] = await db.batch([db.prepare("select power_save from riders where rider_id = ? and status = 'Active'").bind(riderId)]);
  const r = (chk.results || [])[0] as { power_save: number } | undefined;   // batch, so the request's D1 meter counts it
  if (!r) throw new UserError('Please join first.');
  if (!Number(r.power_save)) throw new UserError('Saving your Peloton power is off. Turn it on in Settings ⚙ first.');
  const day = new Date(now * 1000).toISOString().slice(0, 10);
  const stmts = rows.filter((t) => JSON.parse(t.watts).some((w: number) => w > 0)).map((t) => db.prepare(
    `insert into power_traces (rider_id, workout_id, class_id, ridden_at, ftp, step, watts, heartrate, cadence, saved_on, title, length_min)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     on conflict (rider_id, workout_id) do update set class_id = excluded.class_id, ridden_at = excluded.ridden_at,
       ftp = excluded.ftp, step = excluded.step, watts = excluded.watts, heartrate = excluded.heartrate,
       cadence = excluded.cadence, saved_on = excluded.saved_on, title = excluded.title, length_min = excluded.length_min`)
    .bind(riderId, t.workout_id, t.class_id, t.ridden_at, t.ftp, t.step, t.watts, t.heartrate, t.cadence, day, t.title, t.length_min));
  // Keep the newest KEEP rides by ride time.
  stmts.push(db.prepare(
    `delete from power_traces where rider_id = ? and workout_id not in
       (select workout_id from power_traces where rider_id = ? order by ridden_at desc limit ${KEEP})`).bind(riderId, riderId));
  const list = db.prepare('select workout_id, class_id, ridden_at, title, length_min from power_traces where rider_id = ? order by ridden_at desc limit ?')
    .bind(riderId, KEEP);
  const res = await db.batch([...stmts, list]);
  return { saved: savedList((res[res.length - 1].results || []) as SavedRow[]) };
}

/**
 * One of the rider's own saved rides, as stored: readings every `step` seconds, which the browser expands. The
 * traces are already JSON text in the row, so they go into the response as they are (no parsing or expanding here:
 * a few hundred bytes of string work instead of rebuilding about 11,000 numbers per hour of ride).
 */
export async function powerTraceJson(db: D1Database, riderId: string, workoutId: string): Promise<string> {
  if (!HEX32.test(workoutId)) throw new UserError('Unknown ride.');
  const [res] = await db.batch([db.prepare('select * from power_traces where rider_id = ? and workout_id = ?').bind(riderId, workoutId)]);
  const t = (res.results || [])[0] as TraceRow | undefined;
  if (!t) throw new UserError('That ride isn\'t saved any more. Run Rides Sync to save your newest rides.');
  const arr = (v: string) => (/^\[[0-9,]*\]$/.test(v) ? v : '[]');   // stored by cleanTraces: digits and commas only
  return `{"workoutId":${JSON.stringify(t.workout_id)},"classId":${JSON.stringify(t.class_id)},"at":${Number(t.ridden_at)},` +
    `"ftp":${Number(t.ftp) || 0},"source":"peloton","step":${Number(t.step) || 5},` +
    `"watts":${arr(t.watts)},"heartrate":${arr(t.heartrate)},"cadences":${arr(t.cadence)}}`;
}

/**
 * For the Rides Sync bookmark, which runs on Peloton's site and can't see the rider's settings: is Saved power on for
 * this Peloton account? Answers only yes or no (no rides, no other details), and no for unknown accounts.
 * Rides Sync v7+ sends the Peloton user id (`pid`): the rider synced from it wins (unique index riders_by_peloton_id).
 * Before an account's first sync from Rides Sync v7, or from older versions (no id), the username decides; with an id,
 * an account already synced from another Peloton account never answers for this one. One round trip, two seeks.
 */
export async function powerOnFor(db: D1Database, username: string, pelotonId = '') {
  const pid = /^[0-9a-f]{32}$/.test(pelotonId) ? pelotonId : '';
  const byName = /^[A-Za-z0-9_.-]{1,40}$/.test(username);
  if (!pid && !byName) return { on: false };
  const cols = `select r.power_save, exists (select 1 from power_traces t where t.rider_id = r.rider_id) as has from riders r`;
  const stmts: D1PreparedStatement[] = [];
  if (pid) stmts.push(db.prepare(`${cols} where r.peloton_user_id = ? and r.status = 'Active' limit 1`).bind(pid));
  if (byName) stmts.push(pid
    ? db.prepare(`${cols} where r.peloton_username = ? collate nocase and r.status = 'Active'
                   and (r.peloton_user_id is null or r.peloton_user_id = ?) limit 1`).bind(username, pid)
    : db.prepare(`${cols} where r.peloton_username = ? collate nocase and r.status = 'Active' limit 1`).bind(username));
  const res = await db.batch(stmts);
  type Hit = { power_save?: number; has?: number };
  const r = res.map((x) => (x.results || [])[0] as Hit | undefined).find(Boolean);
  const on = !!Number(r?.power_save);
  // fresh: on, with nothing saved yet (just turned on, or turned off and on again): send the newest 5 again.
  return on ? { on, fresh: !Number(r?.has) } : { on };
}
