// Measures rows read/written for the RPZ rider tables in Sean's RPZ_DB (worker/migrations-rpz), for the
// Phase 1 merge request's cost section (MERGE.md). Applies his migrations to a throwaway local D1, seeds
// synthetic riders at the given scale, then runs draft SQL for each rider action (the handlers aren't
// ported yet) and prints D1's meta.rows_read / rows_written and EXPLAIN QUERY PLAN per statement, plus the
// buddies snapshot's size and JSON.parse time.
//
//   node scripts/measure-rpz-db.mjs --worker <Sean's worker dir> [--riders 300] [--rides 300]
//        [--cw 250] [--p60 150] [--plan] [--json out.json]
//
// Routes that exist on Sean's worker are measured there instead, from their own queries: `npm run measure:rows --
// --rpz` (its seed adds a 10-class fourth challenge and 15 type rules). This script is for draft SQL.
//
// --rides is matched rides per rider (completions rows), --cw / --p60 the CW-PZ and PZ60Plus class counts
// (P29 is 9 weeks x 4 days). Synthetic data only: no rider data is read or written anywhere but the
// temporary directory.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
  return acc;
}, []));
if (!args.worker) { console.error("measure-rpz-db: --worker <Sean's worker dir> is required"); process.exit(2); }
const WORKER = resolve(args.worker);
const N = Number(args.riders || 300), R = Number(args.rides || 300);
const SIZES = { P29: 36, 'CW-PZ': Number(args.cw || 250), PZ60Plus: Number(args.p60 || 150) };
const PLAN = !!args.plan;

// Deterministic pseudo-random numbers, so runs compare.
let seed = 42;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const uuid = (i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

const dir = mkdtempSync(join(tmpdir(), 'rpz-measure-'));
execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'RPZ_DB', '--local', '--persist-to', dir], {
  cwd: WORKER, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' },
});
const req = createRequire(join(WORKER, 'package.json'));
const { getPlatformProxy } = await import(pathToFileURL(req.resolve('wrangler')).href);
const proxy = await getPlatformProxy({ configPath: join(WORKER, 'wrangler.toml'), persist: { path: join(dir, 'v3') }, remoteBindings: false });
const db = proxy.env.RPZ_DB;

// ---------- seed ----------
async function insertRows(table, cols, rows) {
  for (let i = 0; i < rows.length; i += 400) {
    const chunk = rows.slice(i, i + 400).map((r) => `(${r.map((v) => (v === null ? 'NULL' : typeof v === 'number' ? v : q(v))).join(',')})`);
    await db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES ${chunk.join(',')}`).run();
  }
}
const now = '2026-12-06T12:00:00.000Z';
const ids = Array.from({ length: N }, (_, i) => uuid(i + 1));
await insertRows('accounts', ['account_id', 'name', 'created_at', 'last_signin_at'], ids.map((a, i) => [a, `Rider ${i}`, now, now]));
await insertRows('identities', ['provider', 'subject', 'account_id', 'name', 'added_at'],
  ids.map((a, i) => ['google', '1' + String(i).padStart(20, '0'), a, `Rider ${i}`, now]));
await insertRows('sessions', ['token_hash', 'account_id', 'created_at', 'expires_at'],
  ids.map((a, i) => [`hash${String(i).padStart(39, '0')}`, a, now, '2027-03-01T00:00:00.000Z']));
const vis = (i) => (i % 10 < 5 ? 'Everyone' : i % 10 < 7 ? 'Friends' : 'Nobody');
await insertRows('riders', ['account_id', 'peloton_username', 'discord_name', 'visibility', 'challenge_view', 'created_at',
  'last_sync_on', 'power_save', 'full_owed'],
  ids.map((a, i) => [a, `PelotonRider_${i}`, i % 3 ? `discord_${i}` : '', vis(i), '', now, '2026-12-05T20:00:00.000Z', i % 3 === 0 ? 1 : 0, '']));

await insertRows('challenges', ['id', 'name', 'kind', 'instructors', 'types', 'count_from', 'count_to', 'status', 'library_refreshed_on',
  'hidden_by_default'], [
  ['P29', 'Program 29', 'Program', 'Multiple', 'PZ,PZE,PZMax,FTP', '2026-10-26', '2026-12-27', 'Active', now, 0],
  ['CW-PZ', "Charlotte's PZ Cleaners", 'Library', 'Charlotte Weidenbach', 'PZ,PZE,PZMax', null, null, 'Active', now, 0],
  ['PZ60Plus', 'PZ 60Plus', 'Library', 'Multiple', 'PZ,PZE,PZMax', null, null, 'Active', now, 1],
]);
await insertRows('type_rules', ['ord', 'title_contains', 'type', 'grid_order'],
  ['Power Zone Max', 'Power Zone Endurance', 'FTP', 'Power Zone'].map((t, i) => [i + 1, t, ['PZMax', 'PZE', 'FTP', 'PZ'][i], i + 1]));
const classes = [];
let seq = 0;
for (const [ch, n] of Object.entries(SIZES)) {
  for (let i = 0; i < n; i++) {
    const air = 1700000000 + Math.floor(rnd() * 96000000 / 1800) * 1800, len = pick([20, 30, 45, 60, 75, 90]);
    const title = `${len} min Power Zone Endurance Ride ${ch} ${i}`;
    classes.push([ch, (ch + i).padEnd(32, 'x').slice(0, 32), `${air}|${len}|${title.toLowerCase()}`, title, 'Some Instructor', len,
      pick(['PZ', 'PZE', 'PZMax']), air, ch === 'P29' ? Math.floor(i / 4) + 1 : null, ch === 'P29' ? ['Mon', 'Wed', 'Thu', 'Sat'][i % 4] : '',
      0, '2026-11-01', ch === 'P29' ? 'Program' : 'Library', ++seq]);
  }
}
await insertRows('classes', ['challenge_id', 'peloton_class_id', 'class_key', 'title', 'instructor', 'length_min', 'type', 'air_epoch',
  'week', 'slot', 'retired', 'added_on', 'source', 'seq'], classes);
const keys = classes.map((c) => c[2]);
const comps = [], manual = [], friends = [], rsvps = [], traces = [];
const series = (n, lo, hi) => JSON.stringify(Array.from({ length: n }, () => lo + Math.floor(rnd() * (hi - lo))));
ids.forEach((a, i) => {
  const used = new Set();
  for (let k = 0; k < Math.min(R, keys.length * 3); k++) {
    let t; do t = 1700000000 + Math.floor(rnd() * 96000000); while (used.has(t));
    used.add(t);
    comps.push([a, t, pick(keys), 'sync']);
  }
  const mset = new Set();
  for (let k = 0; k < 5; k++) { const c = pick(classes); mset.add(`${c[0]}\u0000${c[1]}`); }
  for (const m of mset) { const [ch, id] = m.split('\u0000'); manual.push([a, ch, id, now]); }
  const fset = new Set();
  for (let k = 0; k < 5; k++) { const f = pick(ids); if (f !== a) fset.add(f); }
  for (const f of fset) friends.push([a, f, now]);
  if (i % 10 < 3) rsvps.push(['sat-2026-12-12', a, pick(['in', 'maybe', 'out']), now]);
  if (i % 3 === 0) for (let k = 0; k < 5; k++) {
    traces.push([a, `w${i}_${k}`.padEnd(32, '0'), 'c'.repeat(32), `45 min Power Zone Ride`, 45, 1790000000 + k * 86400, 200, 5,
      series(540, 80, 350), series(540, 90, 180), series(540, 60, 110), now]);
  }
});
await insertRows('completions', ['account_id', 'ridden_at', 'class_key', 'source'], comps);
await insertRows('manual', ['account_id', 'challenge_id', 'peloton_class_id', 'added_on'], manual);
await insertRows('friends', ['account_id', 'friend_id', 'added_on'], friends);
await insertRows('group_rsvps', ['event_id', 'account_id', 'status', 'updated_on'], rsvps);
await insertRows('strava_links', ['account_id', 'athlete_id', 'name', 'ftp', 'access', 'refresh', 'expires_at', 'connected_on'],
  ids.slice(0, 10).map((a, i) => [a, 1000 + i, `Athlete ${i}`, 200, 'a'.repeat(40), 'r'.repeat(40), 1790000000, now]));
for (let i = 0; i < traces.length; i += 5) {
  await insertRows('power_traces', ['account_id', 'workout_id', 'class_id', 'title', 'length_min', 'ridden_at', 'ftp', 'step', 'watts',
    'heartrate', 'cadence', 'saved_on'], traces.slice(i, i + 5));
}

// ---------- measure ----------
const me = ids[0], other = ids[1], hash = `hash${'0'.padStart(39, '0')}`;
const report = [];
async function scenario(name, stmts) {
  const prepared = stmts.map(([sql, ...b]) => db.prepare(sql).bind(...b));
  const res = await db.batch(prepared);
  const lines = res.map((r, i) => ({ sql: stmts[i][0].replace(/\s+/g, ' ').trim(), read: r.meta.rows_read, written: r.meta.rows_written, rows: r.results?.length ?? 0 }));
  if (PLAN) for (const [i, [sql, ...b]] of stmts.entries()) {
    if (!/^\s*(select|with)/i.test(sql)) continue;
    const p = await db.prepare(`EXPLAIN QUERY PLAN ${sql}`).bind(...b).all();
    lines[i].plan = p.results.map((x) => x.detail);
  }
  const total = { read: lines.reduce((s, l) => s + l.read, 0), written: lines.reduce((s, l) => s + l.written, 0) };
  report.push({ name, ...total, lines });
  return res;
}
const SESSION = [`SELECT account_id FROM sessions WHERE token_hash = ? AND expires_at > ?`, hash, now];
const keysOf = `SELECT class_key FROM classes WHERE challenge_id = ?`;

await scenario('me (boot profile)', [
  SESSION,
  [`SELECT * FROM accounts WHERE account_id = ?`, me],
  [`SELECT * FROM riders WHERE account_id = ?`, me],
  [`SELECT max(ridden_at) AS last FROM completions WHERE account_id = ?`, me],
  [`SELECT r.peloton_username, r.visibility, EXISTS (SELECT 1 FROM friends f2 WHERE f2.account_id = r.account_id AND f2.friend_id = ?) AS lists_me
      FROM friends f JOIN riders r ON r.account_id = f.friend_id WHERE f.account_id = ? LIMIT 500`, me, me],
  [`SELECT * FROM challenges WHERE status = 'Active' LIMIT 100`],
  [`SELECT ch.id, (SELECT max(c.week) FROM classes c WHERE c.challenge_id = ch.id) AS weeks FROM challenges ch
      WHERE ch.kind = 'Program' AND ch.status = 'Active' LIMIT 100`],
  [`SELECT type, grid_order FROM type_rules WHERE grid_order IS NOT NULL ORDER BY grid_order LIMIT 50`],
  [`SELECT * FROM strava_links WHERE account_id = ?`, me],
  [`SELECT provider, name FROM identities WHERE account_id = ? LIMIT 10`, me],
  [`SELECT workout_id, class_id, ridden_at, title, length_min FROM power_traces WHERE account_id = ? ORDER BY ridden_at DESC LIMIT 5`, me],
  [`SELECT c.challenge_id, min(c.air_epoch) AS air_from FROM challenges ch CROSS JOIN classes c ON c.challenge_id = ch.id
      WHERE ch.status = 'Active' AND c.added_on >= (SELECT substr(last_sync_on, 1, 10) FROM riders WHERE account_id = ?) GROUP BY c.challenge_id`, me],
]);
for (const ch of Object.keys(SIZES)) {
  await scenario(`progress ${ch}`, [
    SESSION,
    [`SELECT * FROM riders WHERE account_id = ?`, me],
    [`SELECT * FROM challenges WHERE id = ? AND status = 'Active'`, ch],
    [`SELECT * FROM classes WHERE challenge_id = ? AND type != 'Other' ORDER BY seq LIMIT 5000`, ch],
    [`SELECT class_key, ridden_at FROM completions WHERE account_id = ? AND class_key IN (${keysOf}) LIMIT 20000`, me, ch],
    [`SELECT peloton_class_id FROM manual WHERE account_id = ? AND challenge_id = ? LIMIT 5000`, me, ch],
  ]);
}

// Buddies snapshot rebuild: the shared reads, then one row written. Shape (draft, decided in the buddies MR): the
// challenge's class ids once, then per sharing rider their account, name, Discord, visibility and the indexes of
// the classes they still need ("n") — and, for comparison, of the classes they've done ("x").
const snapshots = {};
for (const ch of Object.keys(SIZES)) {
  const res = await scenario(`snapshot rebuild ${ch} (reads)`, [
    [`SELECT peloton_class_id, class_key FROM classes WHERE challenge_id = ? AND type != 'Other' AND retired = 0 ORDER BY seq LIMIT 5000`, ch],
    [`SELECT account_id, peloton_username, discord_name, visibility FROM riders WHERE visibility != 'Nobody' LIMIT 10000`],
    [`SELECT account_id, class_key FROM completions WHERE class_key IN (${keysOf}) LIMIT 200000`, ch],
    [`SELECT account_id, peloton_class_id FROM manual WHERE challenge_id = ? LIMIT 50000`, ch],
  ]);
  const [cls, riders, done, marks] = res.map((r) => r.results);
  const idx = new Map(cls.map((c, i) => [c.peloton_class_id, i]));
  const byKey = new Map();
  cls.forEach((c, i) => { if (!byKey.has(c.class_key)) byKey.set(c.class_key, []); byKey.get(c.class_key).push(i); });
  const doneBy = new Map();
  const mark = (a, i) => { if (!doneBy.has(a)) doneBy.set(a, new Set()); doneBy.get(a).add(i); };
  for (const d of done) for (const i of byKey.get(d.class_key) || []) mark(d.account_id, i);
  for (const m of marks) if (idx.has(m.peloton_class_id)) mark(m.account_id, idx.get(m.peloton_class_id));
  const all = cls.map((_, i) => i);
  const mk = (field) => JSON.stringify({ classes: cls.map((c) => c.peloton_class_id), riders: riders.map((r) => {
    const d = doneBy.get(r.account_id) || new Set();
    return { a: r.account_id, u: r.peloton_username, d: r.discord_name, v: r.visibility[0], [field]: field === 'n' ? all.filter((i) => !d.has(i)) : [...d] };
  }) });
  const need = mk('n'), doneJson = mk('x');
  const t0 = performance.now(); for (let k = 0; k < 20; k++) JSON.parse(need); const parseMs = (performance.now() - t0) / 20;
  const t1 = performance.now(); for (let k = 0; k < 20; k++) JSON.parse(doneJson); const parseDoneMs = (performance.now() - t1) / 20;
  snapshots[ch] = { classes: cls.length, sharingRiders: riders.length, needBytes: need.length, doneBytes: doneJson.length,
    parseNeedMs: +parseMs.toFixed(2), parseDoneMs: +parseDoneMs.toFixed(2) };
  await scenario(`snapshot rebuild ${ch} (write)`, [
    [`INSERT INTO buddies_snapshot (challenge_id, data, built_at) VALUES (?, ?, ?)
      ON CONFLICT (challenge_id) DO UPDATE SET data = excluded.data, built_at = excluded.built_at`, ch, need, now],
  ]);
}
for (const ch of Object.keys(SIZES)) {
  await scenario(`buddies view ${ch}`, [
    SESSION,
    [`SELECT * FROM riders WHERE account_id = ?`, me],
    [`SELECT data, built_at FROM buddies_snapshot WHERE challenge_id = ?`, ch],
    [`SELECT class_key, ridden_at FROM completions WHERE account_id = ? AND class_key IN (${keysOf}) LIMIT 20000`, me, ch],
    [`SELECT peloton_class_id FROM manual WHERE account_id = ? AND challenge_id = ? LIMIT 5000`, me, ch],
    [`SELECT account_id, friend_id FROM friends WHERE account_id = ? LIMIT 500`, me],
    [`SELECT account_id, friend_id FROM friends WHERE friend_id = ? LIMIT 500`, me],
  ]);
}

// Ordinary sync: 10 new rides from the last week, classes near them by air time, my recent completions.
const lo = 1795000000, hi = lo + 7 * 86400;
const newRides = Array.from({ length: 10 }, (_, k) => [me, 1796000000 + k * 3600, pick(keys), 'sync']);
await scenario('sync (ordinary, 10 new matched rides)', [
  SESSION,
  [`SELECT * FROM riders WHERE account_id = ?`, me],
  [`SELECT * FROM challenges WHERE status = 'Active' LIMIT 100`],
  [`SELECT * FROM type_rules LIMIT 50`],
  [`SELECT * FROM classes WHERE air_epoch >= ? AND air_epoch <= ? LIMIT 5000`, lo, hi],
  [`SELECT class_key, ridden_at FROM completions WHERE account_id = ? AND ridden_at >= ? LIMIT 50000`, me, lo],
  ...newRides.map((r) => [`INSERT INTO completions (account_id, ridden_at, class_key, source) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`, ...r]),
  [`UPDATE riders SET last_sync_on = ?, full_owed = '' WHERE account_id = ?`, now, me],
]);
await scenario('sync (full: every class, all my rides)', [
  SESSION,
  [`SELECT * FROM riders WHERE account_id = ?`, me],
  [`SELECT * FROM classes WHERE challenge_id IN (SELECT id FROM challenges WHERE status = 'Active') ORDER BY seq LIMIT 20000`],
  [`SELECT class_key, ridden_at FROM completions WHERE account_id = ? AND ridden_at >= 0 LIMIT 50000`, me],
]);
await scenario('toggleManual (mark on)', [
  SESSION,
  [`SELECT * FROM riders WHERE account_id = ?`, me],
  [`SELECT peloton_class_id FROM classes WHERE challenge_id = ? AND peloton_class_id = ?`, 'CW-PZ', classes[40][1]],
  [`SELECT peloton_class_id FROM manual WHERE account_id = ? AND challenge_id = ? AND peloton_class_id = ?`, me, 'CW-PZ', classes[40][1]],
  [`INSERT INTO manual (account_id, challenge_id, peloton_class_id, added_on) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`, me, 'CW-PZ', classes[40][1], now],
]);
await scenario('friendSearch (LIKE scan of riders)', [
  SESSION,
  [`SELECT r.peloton_username FROM riders r WHERE r.account_id != ?
      AND NOT EXISTS (SELECT 1 FROM friends f WHERE f.friend_id = r.account_id AND f.account_id = ?)
      AND (lower(r.peloton_username) = ? OR (r.visibility = 'Everyone' AND lower(r.peloton_username) LIKE ? ESCAPE '\\'))
      ORDER BY lower(r.peloton_username) LIMIT 20`, me, me, 'pelotonrider_12', '%rider_12%'],
]);
await scenario('friendAdd', [
  SESSION,
  [`INSERT INTO friends (account_id, friend_id, added_on) SELECT ?, account_id, ? FROM riders WHERE peloton_username = ? COLLATE NOCASE LIMIT 1
      ON CONFLICT DO NOTHING`, me, now, 'PelotonRider_77'],
]);
await scenario('groupRide (Saturday card)', [
  SESSION,
  [`SELECT ch.id, c.peloton_class_id, c.class_key, c.title FROM challenges ch CROSS JOIN classes c ON c.challenge_id = ch.id
      WHERE ch.kind = 'Program' AND ch.status = 'Active' AND ch.count_from <= ? AND ch.count_to >= ? AND c.slot = ?`, '2026-12-12', '2026-12-12', 'Sat'],
  [`SELECT g.account_id, g.status, r.peloton_username FROM group_rsvps g JOIN riders r ON r.account_id = g.account_id
      WHERE g.event_id = ? ORDER BY g.updated_on LIMIT 1000`, 'sat-2026-12-12'],
]);
await scenario('groupRsvp', [
  SESSION,
  [`INSERT INTO group_rsvps (event_id, account_id, status, updated_on) VALUES (?, ?, 'in', ?)
      ON CONFLICT (event_id, account_id) DO UPDATE SET status = excluded.status, updated_on = excluded.updated_on`, 'sat-2026-12-12', me, now],
]);
const trace = [other, 'w_new'.padEnd(32, '0'), 'c'.repeat(32), '45 min Power Zone Ride', 45, 1797000000, 200, 5,
  series(540, 80, 350), series(540, 90, 180), series(540, 60, 110), now];
await scenario('savePower (one ride, keep 5)', [
  [`SELECT power_save FROM riders WHERE account_id = ?`, other],
  [`INSERT INTO power_traces (account_id, workout_id, class_id, title, length_min, ridden_at, ftp, step, watts, heartrate, cadence, saved_on)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT (account_id, workout_id) DO NOTHING`, ...trace],
  [`DELETE FROM power_traces WHERE account_id = ? AND workout_id NOT IN
      (SELECT workout_id FROM power_traces WHERE account_id = ? ORDER BY ridden_at DESC LIMIT 5)`, other, other],
]);
await scenario('/power-on (Rides Sync)', [
  [`SELECT r.power_save, EXISTS (SELECT 1 FROM power_traces t WHERE t.account_id = r.account_id) AS has
      FROM riders r WHERE r.peloton_username = ? COLLATE NOCASE LIMIT 1`, 'PelotonRider_3'],
]);
await scenario('account delete (cascades)', [[`DELETE FROM accounts WHERE account_id = ?`, ids[3]]]);

// ---------- sizes ----------
const sizes = {};
for (const t of ['riders', 'completions', 'manual', 'friends', 'group_rsvps', 'strava_links', 'power_traces', 'classes', 'buddies_snapshot']) {
  const r = await db.prepare(`SELECT count(*) AS n FROM ${t}`).first();
  sizes[t] = r.n;
}
const dbBytes = (await db.prepare('SELECT 1').run()).meta.size_after;

const out = { scale: { riders: N, matchedRidesPerRider: R, classes: SIZES, powerSavers: traces.length / 5 }, rowCounts: sizes,
  dbBytes, snapshots, scenarios: report };
console.log(JSON.stringify(out, null, 1));
if (args.json) writeFileSync(args.json, JSON.stringify(out, null, 1));
await proxy.dispose();
rmSync(dir, { recursive: true, force: true });
