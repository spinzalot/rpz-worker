#!/usr/bin/env node
// Writes a MADE-UP database with the same tables and columns as Sean's (the ones refresh-planner.mjs reads), for
// local tests and cost measurements without his data. Sizes match the real one: ~1,500 classes, 29 programs.
//   node scripts/make-fake-planner-db.mjs [out.db] [--classes N]
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const n = Number(args[args.indexOf('--classes') + 1]) || 1500;
const out = path.resolve(args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--classes') || path.join(ROOT, '.local', 'planner-refresh', 'fake-sean.db'));
mkdirSync(path.dirname(out), { recursive: true });
rmSync(out, { force: true });

let seed = 42;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
const pick = (a) => a[Math.floor(rnd() * a.length)];

const db = new DatabaseSync(out);
db.exec(`
  CREATE TABLE instructors (id INTEGER PRIMARY KEY, instructor_name TEXT);
  CREATE TABLE ride_types (id INTEGER PRIMARY KEY, description TEXT);
  CREATE TABLE peloton_rides (id INTEGER PRIMARY KEY, external_id TEXT, title TEXT, primary_instructor_id INTEGER,
    duration_seconds INTEGER, pz_ride_type INTEGER, ride_type INTEGER, original_air_time TEXT, estimated_tss REAL,
    is_purged INTEGER, language TEXT, updated_at TEXT);
  CREATE TABLE peloton_ride_time_in_zone (ride_id INTEGER, zone INTEGER, total_seconds_in_zone INTEGER);
  CREATE TABLE peloton_instructor_cues (parent_ride_id INTEGER, segment_type TEXT, start_offset INTEGER, end_offset INTEGER, power_zone_lower INTEGER);
  CREATE TABLE custom_program (id INTEGER PRIMARY KEY, friendly_name TEXT, name TEXT, ride_days TEXT, start_date TEXT);
  CREATE TABLE custom_program_rides (custom_program_id INTEGER, ride_id INTEGER, sort_order INTEGER);
  INSERT INTO instructors VALUES (1,'Instructor A'),(2,'Instructor B'),(3,'Instructor C'),(4,'Instructor D'),(5,'Instructor E');
  INSERT INTO ride_types VALUES (1,'Power Zone'),(2,'Pro Cyclist'),(3,'Low Impact'),(4,'Warm Up Ride');
`);
const ride = db.prepare('INSERT INTO peloton_rides VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
const zone = db.prepare('INSERT INTO peloton_ride_time_in_zone VALUES (?,?,?)');
const cue = db.prepare(`INSERT INTO peloton_instructor_cues VALUES (?,?,?,?,?)`);
db.exec('BEGIN');
for (let id = 1; id <= n; id++) {
  const min = pick([20, 30, 45, 45, 45, 60, 60, 75, 90]);
  const pzt = pick([1, 1, 2, 2, 3, 4]);
  const rt = rnd() < 0.95 ? 1 : pick([2, 3, 4]);
  const ftp = rnd() < 0.01;
  const label = ftp ? 'FTP Test Ride' : { 1: 'Power Zone Ride', 2: 'Power Zone Endurance Ride', 3: 'Power Zone Max Ride', 4: 'Power Zone Recovery Ride' }[pzt];
  const day = new Date(Date.UTC(2017, 0, 1) + Math.floor(rnd() * 3600) * 86400e3).toISOString().slice(0, 10);
  const ext = id.toString(16).padStart(8, '0') + 'fa4e' + 'd'.repeat(20);   // 32 hex characters, clearly fake
  ride.run(id, ext, `${min} min ${label}`, 1 + Math.floor(rnd() * 5), min * 60 + (rnd() < 0.02 ? 30 : 0), pzt, rt,
    day + ' 12:00:00', rnd() < 0.03 ? null : Math.round(min * (0.5 + rnd() * 0.6) * 10) / 10, rnd() < 0.05 ? 1 : 0, 'english',
    '2026-11-' + String(1 + Math.floor(rnd() * 17)).padStart(2, '0') + ' 23:00:03');
  if (rnd() < 0.03) continue;   // a few classes have no zone data at all
  let t = 60;
  const z = [0, 0, 0, 0, 0, 0, 0];
  while (t < 60 + min * 60) {
    const len = Math.min(60 + min * 60 - t, 60 * (1 + Math.floor(rnd() * 5)));
    const pz = 1 + Math.floor(rnd() * 7);
    cue.run(id, 'power_zone', t, t + len, pz);
    z[pz - 1] += len; t += len;
  }
  z.forEach((s, i) => zone.run(id, i + 1, s));
}
db.exec('COMMIT');
const prog = db.prepare('INSERT INTO custom_program VALUES (?,?,?,?,?)');
const pr = db.prepare('INSERT INTO custom_program_rides VALUES (?,?,?)');
for (let p = 1; p <= 29; p++) {
  const weeks = p % 3 ? 9 : 6;
  prog.run(p, `rpz-${p}`, `Fake Program ${p}`, '1, 3, 4, 6', `20${18 + Math.floor(p / 4)}-0${1 + (p % 9)}-01`);
  for (let k = 0; k < weeks * 4; k++) pr.run(p, 1 + Math.floor(rnd() * n), k);
}
db.close();
console.log(`Made-up database: ${n} classes, 29 programs -> ${path.relative(ROOT, out)}`);
