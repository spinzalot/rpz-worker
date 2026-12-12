// node --test scripts/refresh-planner.test.mjs  (npm run test:planner-refresh)
// The refresh script against a made-up copy of Sean's database (never the real one).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openReadOnly, extract, check, toSql, pyRound, classType, lit } from './refresh-planner.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'planner-'));
const file = path.join(dir, 'fake.db');
execFileSync(process.execPath, [path.join(import.meta.dirname, 'make-fake-planner-db.mjs'), file, '--classes', '300'], { stdio: 'ignore' });
test.after(() => rmSync(dir, { recursive: true, force: true }));

test('rounds minutes like Python (halves to even) and maps types like extract.py', () => {
  assert.deepEqual([44.5, 45.5, 45.4, 45.6, 30].map(pyRound), [44, 46, 45, 46, 30]);
  assert.equal(classType(2, 'Pro Cyclist', '45 min FTP'), 'ProC');
  assert.equal(classType(2, 'Power Zone', '20 min FTP Warm Up Ride'), 'FTP');
  assert.equal(classType(2, 'Low Impact', 'x'), 'Other');
  assert.equal(classType(3, 'Power Zone', 'x'), 'PZMax');
  assert.equal(classType(9, 'Power Zone', 'x'), 'Other');
});

test('extracts the contract shape read-only, and writes SQL D1 accepts', async () => {
  const db = await openReadOnly(file);
  assert.throws(() => db.all("insert into instructors values (99, 'x')"), /readonly|read-only|attempt to write/i);
  const data = extract(db); db.close();
  check(data);
  assert.equal(data.version, 2);
  assert.equal(data.classes.length, 300);
  assert.equal(data.programs.length, 29);
  const c = data.classes.find((x) => x.seg);
  assert.deepEqual(Object.keys(c), ['id', 'title', 'instructor', 'min', 'type', 'aired', 'tss', 'zoneSec', 'seg', 'purged', 'lang']);
  assert.equal(c.zoneSec.length, 7);
  assert.equal(c.seg.length % 3, 0);
  assert.ok(data.classes.some((x) => x.zoneSec === null && x.seg === null), 'classes without zone data stay null');
  assert.deepEqual(data.programs[0].days, ['Mon', 'Wed', 'Thu', 'Sat']);
  const { sql, counts } = toSql(data, '2026-12-12T00:00:00.000Z');
  assert.deepEqual(counts, { classes: 300, programs: 29, program_rides: data.programs.reduce((n, p) => n + p.rides.length, 0) });
  for (const s of sql.split(';\n')) assert.ok(s.length < 100_000, 'every statement under D1\'s 100 KB');
  assert.ok(sql.lastIndexOf('planner_meta') > sql.lastIndexOf('planner_program_rides'), 'meta goes in last');
});

test('refuses data the tables would reject, and quotes SQL safely', () => {
  const ok = { snapshot: 's', classes: [{ id: 'a' }], programs: [] };
  assert.throws(() => check({ ...ok, snapshot: null }), /snapshot/);
  assert.throws(() => check({ ...ok, classes: [{ id: 'a' }, { id: 'a' }] }), /twice/);
  assert.throws(() => check({ ...ok, programs: [{ slug: 'p' }, { slug: 'p' }] }), /repeated/);
  assert.equal(lit("Rock 'n' Roll"), "'Rock ''n'' Roll'");
  assert.equal(lit(NaN), 'NULL');
  assert.equal(lit(true), '1');
});
