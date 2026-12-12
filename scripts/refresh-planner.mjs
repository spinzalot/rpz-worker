#!/usr/bin/env node
// Refreshes the RPZ Planner's database (PLANNER_DB, "rpz-planner") from a local copy of Sean's SQLite database.
// Replaces the old handoff/scripts/extract.py (same SQL, same type mapping) and writes to D1 instead of a JSON file.
//
//   node scripts/refresh-planner.mjs <path to Sean's .db> [--local | --remote] [--dry-run]
//
//   --local    (default) the local D1 that `npx wrangler dev` uses
//   --remote   the real rpz-planner database on Cloudflare (wrangler asks you to confirm new migrations)
//   --dry-run  write the SQL file and print the counts, apply nothing
//
// Works in Windows PowerShell, macOS and Linux: Node only (22.5+ for node:sqlite; or `npm i better-sqlite3`).
// Sean's database is opened read-only. The SQL it writes goes to .local/planner-refresh/ (git-ignored):
// it is a copy of Sean's data, so never commit it, and never commit the .db file.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DB_NAME = 'rpz-planner';
const OUT_DIR = path.join(ROOT, '.local', 'planner-refresh');
const MAX_STATEMENT = 50_000;   // characters per INSERT; D1 allows 100 KB per statement

const PZ_TYPES = { 1: 'PZ', 2: 'PZE', 3: 'PZMax', 4: 'PZR' };
const DAY_NAMES = { 0: 'Sun', 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat' };

/** Sean's database, read-only: node:sqlite if this Node has it, else better-sqlite3. */
export async function openReadOnly(file) {
  if (!existsSync(file)) throw new Error(`No database at ${file}`);
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(file, { readOnly: true });
    return { driver: 'node:sqlite', all: (sql, ...a) => db.prepare(sql).all(...a), close: () => db.close() };
  } catch (e) {
    if (!/node:sqlite|ERR_UNKNOWN_BUILTIN_MODULE|No such built-in/i.test(String(e))) throw e;
  }
  let Database;
  try { ({ default: Database } = await import('better-sqlite3')); } catch {
    throw new Error('This Node has no node:sqlite. Update Node to 22.5 or later, or run: npm i --no-save better-sqlite3');
  }
  const db = new Database(file, { readonly: true, fileMustExist: true });
  return { driver: 'better-sqlite3', all: (sql, ...a) => db.prepare(sql).all(...a), close: () => db.close() };
}

/** Python's round(): halves go to the even number (extract.py used it for minutes). */
export function pyRound(x) {
  const f = Math.floor(x), d = x - f;
  if (d === 0.5) return f % 2 === 0 ? f : f + 1;
  return Math.round(x);
}

export function classType(pzType, rideTypeDesc, title) {
  if (rideTypeDesc === 'Pro Cyclist') return 'ProC';
  if (String(title).includes('FTP')) return 'FTP';
  if (rideTypeDesc === 'Low Impact' || rideTypeDesc === 'Warm Up Ride') return 'Other';
  return PZ_TYPES[pzType] ?? 'Other';
}

/** Sean's tables -> { snapshot, classes, programs }, field for field as extract.py built designer-data.json. */
export function extract(db) {
  const zones = new Map();
  for (const r of db.all('select ride_id, zone, total_seconds_in_zone from peloton_ride_time_in_zone')) {
    if (!(r.zone >= 1 && r.zone <= 7)) continue;
    if (!zones.has(r.ride_id)) zones.set(r.ride_id, [0, 0, 0, 0, 0, 0, 0]);
    zones.get(r.ride_id)[r.zone - 1] = r.total_seconds_in_zone;
  }
  // Zone-target segments per class: flat [start, end, zone, start, end, zone, ...] in seconds.
  const segs = new Map();
  for (const r of db.all(`select parent_ride_id, start_offset, end_offset, power_zone_lower
                          from peloton_instructor_cues where segment_type = 'power_zone'
                          order by parent_ride_id, start_offset`)) {
    if (!segs.has(r.parent_ride_id)) segs.set(r.parent_ride_id, []);
    segs.get(r.parent_ride_id).push(r.start_offset, r.end_offset, r.power_zone_lower);
  }

  const classes = [], byRow = new Map();
  for (const r of db.all(`select r.id, r.external_id as ext, r.title, coalesce(i.instructor_name, '') as ins, r.duration_seconds as dur,
                                 r.pz_ride_type as pzt, coalesce(t.description, '') as rtd, substr(r.original_air_time, 1, 10) as air,
                                 r.estimated_tss as tss, r.is_purged as purged, r.language as lang
                          from peloton_rides r
                          left join instructors i on i.id = r.primary_instructor_id
                          left join ride_types t on t.id = r.ride_type`)) {
    byRow.set(r.id, r.ext);
    classes.push({
      id: r.ext, title: r.title, instructor: r.ins, min: pyRound(r.dur / 60), type: classType(r.pzt, r.rtd, r.title),
      aired: r.air, tss: r.tss ?? null, zoneSec: zones.get(r.id) ?? null, seg: segs.get(r.id) ?? null,
      purged: !!r.purged, lang: r.lang ?? null,
    });
  }

  const ridesByProgram = new Map();
  for (const r of db.all('select custom_program_id as pid, ride_id from custom_program_rides order by custom_program_id, sort_order')) {
    if (!ridesByProgram.has(r.pid)) ridesByProgram.set(r.pid, []);
    ridesByProgram.get(r.pid).push(r.ride_id);
  }
  const programs = [];
  for (const p of db.all('select id, friendly_name as slug, name, ride_days as days, start_date as start from custom_program order by start_date')) {
    const dayList = String(p.days).replace(/ /g, '').split(',').map((d) => {
      const name = DAY_NAMES[parseInt(d, 10)];
      if (!name) throw new Error(`Program ${p.slug}: unknown ride day "${d}" in "${p.days}"`);
      return name;
    });
    const perWeek = dayList.length;
    const rides = (ridesByProgram.get(p.id) || []).map((rideId, k) =>
      ({ week: Math.floor(k / perWeek) + 1, day: dayList[k % perWeek], id: byRow.get(rideId) ?? null }));
    programs.push({ slug: p.slug, name: p.name, start: p.start, days: dayList, weeks: Math.ceil(rides.length / perWeek), rides });
  }

  const snapshot = db.all('select max(updated_at) as s from peloton_rides')[0]?.s ?? null;
  return { version: 2, snapshot, classes, programs };
}

/** Checks the planner tables' rules before anything is written (a failed load half-way is worse). */
export function check(data) {
  if (!data.snapshot) throw new Error('No snapshot: peloton_rides has no updated_at. Is this the right database?');
  if (!data.classes.length) throw new Error('No classes found in peloton_rides.');
  const seen = new Set(), dupes = new Set();
  for (const c of data.classes) {
    if (!c.id) throw new Error(`A class has no external_id: "${c.title}"`);
    if (seen.has(c.id)) dupes.add(c.id); else seen.add(c.id);
  }
  if (dupes.size) throw new Error(`Classes listed twice in peloton_rides (external_id): ${[...dupes].slice(0, 5).join(', ')}`);
  const slugs = new Set();
  for (const p of data.programs) {
    if (!p.slug || slugs.has(p.slug)) throw new Error(`Program slug missing or repeated: "${p.slug}"`);
    slugs.add(p.slug);
  }
}

export function lit(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'bigint') return String(v);
  return "'" + String(v).replace(/'/g, "''") + "'";
}

/** Multi-row INSERTs, each under MAX_STATEMENT characters. */
function inserts(table, columns, rows) {
  const head = `INSERT INTO ${table} (${columns.join(', ')}) VALUES\n`;
  const out = [];
  let parts = [], size = head.length;
  for (const row of rows) {
    const t = '(' + row.map(lit).join(', ') + ')';
    if (parts.length && size + t.length + 2 > MAX_STATEMENT) { out.push(head + parts.join(',\n') + ';'); parts = []; size = head.length; }
    parts.push(t); size += t.length + 2;
  }
  if (parts.length) out.push(head + parts.join(',\n') + ';');
  return out;
}

/** The whole load as SQL: replace every catalog row, then the meta (last, so the version changes only at the end). */
export function toSql(data, loadedAt) {
  const rides = data.programs.flatMap((p) => p.rides.map((r, pos) => [p.slug, pos, r.week, r.day, r.id]));
  const counts = { classes: data.classes.length, programs: data.programs.length, program_rides: rides.length };
  const sql = [
    '-- RPZ Planner refresh: a copy of Sean\'s data. Do not commit.',
    'DELETE FROM planner_program_rides;', 'DELETE FROM planner_programs;', 'DELETE FROM planner_classes;',
    ...inserts('planner_classes', ['seq', 'id', 'title', 'instructor', 'min', 'type', 'aired', 'tss', 'zone_sec', 'seg', 'purged', 'lang'],
      data.classes.map((c, i) => [i + 1, c.id, c.title, c.instructor, c.min, c.type, c.aired, c.tss,
        c.zoneSec ? JSON.stringify(c.zoneSec) : null, c.seg ? JSON.stringify(c.seg) : null, c.purged, c.lang])),
    ...inserts('planner_programs', ['slug', 'name', 'start', 'days', 'weeks', 'seq'],
      data.programs.map((p, i) => [p.slug, p.name, p.start, p.days.join(','), p.weeks, i + 1])),
    ...inserts('planner_program_rides', ['slug', 'pos', 'week', 'day', 'class_id'], rides),
    'DELETE FROM planner_meta;',
    ...inserts('planner_meta', ['key', 'value'], [['snapshot', data.snapshot], ['loaded_at', loadedAt],
      ...Object.entries(counts).map(([k, v]) => [k, String(v)])]),
  ];
  return { sql: sql.join('\n') + '\n', counts, statements: sql.length - 1 };
}

/** npx wrangler ..., from the repo folder. shell: true so Windows finds npx.cmd; paths are quoted.
 *  capture: keep wrangler's output (shown only if it fails) instead of printing it. */
function wrangler(args, capture = false) {
  const r = spawnSync('npx', ['wrangler', ...args], { cwd: ROOT, shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    stdio: capture ? ['inherit', 'pipe', 'pipe'] : 'inherit' });
  if (r.status !== 0) {
    if (capture) console.error((r.stdout || '').slice(-4000) + (r.stderr || '').slice(-4000));
    throw new Error(`wrangler ${args.slice(0, 3).join(' ')} failed (exit ${r.status}).`);
  }
  return r.stdout || '';
}
const q = (p) => `"${p}"`;

async function main(argv) {
  const flags = new Set(argv.filter((a) => a.startsWith('--')));
  const files = argv.filter((a) => !a.startsWith('--'));
  const unknown = [...flags].filter((f) => !['--local', '--remote', '--dry-run'].includes(f));
  if (files.length !== 1 || unknown.length || (flags.has('--local') && flags.has('--remote'))) {
    console.error('Usage: node scripts/refresh-planner.mjs <path to Sean\'s .db> [--local | --remote] [--dry-run]');
    process.exit(2);
  }
  const where = flags.has('--remote') ? '--remote' : '--local';
  const t0 = Date.now();
  const db = await openReadOnly(path.resolve(files[0]));
  let data;
  try { data = extract(db); } finally { db.close(); }
  check(data);
  const { sql, counts, statements } = toSql(data, new Date().toISOString());
  mkdirSync(OUT_DIR, { recursive: true });
  const out = path.join(OUT_DIR, 'planner-load.sql');
  writeFileSync(out, sql);
  console.log(`Read ${files[0]} (${db.driver}) in ${Date.now() - t0} ms`);
  console.log(`  snapshot ${data.snapshot}`);
  console.log(`  ${counts.classes} classes, ${counts.programs} programs, ${counts.program_rides} program rides`);
  console.log(`  ${statements} statements, ${(sql.length / 1024).toFixed(0)} KB -> ${path.relative(ROOT, out)}`);
  if (flags.has('--dry-run')) { console.log('Dry run: nothing applied.'); return; }

  console.log(`\nApplying to ${DB_NAME} (${where.slice(2)})...`);
  wrangler(['d1', 'migrations', 'apply', DB_NAME, where]);
  wrangler(['d1', 'execute', DB_NAME, where, '--yes', '--file', q(out)], true);
  console.log('Loaded.');
  const json = wrangler(['d1', 'execute', DB_NAME, where, '--json', '--command', q(
    "SELECT (SELECT count(*) FROM planner_classes) AS classes, (SELECT count(*) FROM planner_programs) AS programs, " +
    "(SELECT count(*) FROM planner_program_rides) AS program_rides, (SELECT value FROM planner_meta WHERE key = 'snapshot') AS snapshot")], true);
  const now = JSON.parse(json.slice(json.search(/^\[/m)))[0].results[0];
  console.log(`\nIn ${DB_NAME} (${where.slice(2)}) now: snapshot ${now.snapshot}; ${now.classes} classes, ${now.programs} programs, ${now.program_rides} program rides`);
  if (now.classes !== counts.classes || now.programs !== counts.programs || now.program_rides !== counts.program_rides || now.snapshot !== data.snapshot) {
    throw new Error('The database does not match what was sent. Run the refresh again.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((e) => { console.error('\nRefresh failed: ' + (e instanceof Error ? e.message : e)); process.exit(1); });
}
