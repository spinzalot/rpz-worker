/**
 * Checks that the merged worker's port of match.ts and dates.ts behaves exactly like this repo's: feeds both
 * the same random Peloton CSVs, class lists, timestamps and dates (seeded, repeatable) and compares every
 * result. The one expected difference, the missing-column message, is compared by the column it names.
 *
 *   node --experimental-strip-types scripts/compare-match-port.ts <merged worker dir> [files]   (SEED=n to vary)
 *
 * Exit 1 on any difference. Dec 8, 2026: 10,000 files (SEED=777) and 3,000 (default seed), no differences.
 */
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

const [workerDir, nArg] = process.argv.slice(2);
if (!workerDir) { console.error("usage: compare-match-port.ts <merged worker dir> [files]"); process.exit(2); }
// Copies both versions to a temp dir; Node's type stripping needs the ".ts" on the beta's import.
const tmp = mkdtempSync(join(tmpdir(), "rpz-port-"));
const here = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "rpz");
const betaDir = join(tmp, "beta"), portDir = join(tmp, "port");
for (const [from, to] of [[here, betaDir], [join(workerDir, "src", "rpz"), portDir]] as const) {
  for (const f of ["match.ts", "dates.ts"]) {
    cpSync(join(from, f), join(to, f));
    writeFileSync(join(to, f), readFileSync(join(to, f), "utf8").replace(/from '\.\/dates'/, "from './dates.ts'"));
  }
}
const load = async (dir: string) => ({
  m: await import(pathToFileURL(`${dir}/match.ts`).href),
  d: await import(pathToFileURL(`${dir}/dates.ts`).href),
});
const B = await load(betaDir!);
const P = await load(portDir!);
const N = Number(nArg ?? 2000);

// Seeded PRNG so a run can be repeated.
let seed = Number(process.env.SEED ?? 20261208);
const rnd = () => {   // mulberry32
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
};
const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)]!;
const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));

const counts: Record<string, number> = {};
const stats: Record<string, number> = {};
const diffs: string[] = [];
function same(name: string, input: unknown, fb: () => unknown, fp: () => unknown) {
  const run = (f: () => unknown) => {
    try { return { v: f() }; } catch (e) { return { err: String((e as Error).message) }; }
  };
  const b = run(fb), p = run(fp);
  counts[name] = (counts[name] ?? 0) + 1;
  // Expected difference: the missing-column message (beta: "<user>: CSV has no "x" column. Columns: …",
  // port: CsvError "Your file has no "x" column."). Compare which column is named.
  const col = (s?: string) => /no "([^"]+)" column/.exec(s ?? "")?.[1];
  if ("err" in b || "err" in p) {
    if (col(b.err) && col(b.err) === col(p.err)) { counts[name + " (missing column, same column)"] = (counts[name + " (missing column, same column)"] ?? 0) + 1; return; }
  }
  if (!isDeepStrictEqual(b, p) && diffs.length < 20) diffs.push(`${name}\n  input: ${JSON.stringify(input).slice(0, 300)}\n  beta: ${JSON.stringify(b).slice(0, 300)}\n  port: ${JSON.stringify(p).slice(0, 300)}`);
}

// ---------- generators ----------
const TITLES = [
  "60 min Power Zone Endurance Ride", "45 min Power Zone Ride", "30 min Power Zone Max Ride",
  "45 min Power Zone Ride: Pop", "20 min Power Zone Ride – Intervals", "60 min Power Zone Ride—Hills",
  "Power Zone FTP Test Ride", "45 min Pop Ride", "30 min Climb Ride", "75 min PZ Endurance, \"Long\" Ride",
  "45 min Power Zone Ride\nTwo lines", "  20 min   Power  Zone Ride  ", "30 min Power Zone Ride Ève",
];
const INSTRUCTORS = ["Erik Jäger", "Erik Jager", "Denis Morton", "Matt Wilpers", "Christine D'Ercole", "Multiple", "", "Olivia Amato", "Charlotte Weidenbach"];
const LENGTHS = [20, 30, 45, 60, 75, 90];
const ZONES = ["-05", "-06", "-0500", "+01:00", "+0530", "-5", "0", "CDT", "CST", "EDT", "EST", "PDT", "PST", "MDT", "MST", "HST", "BST", "GMT", "UTC", "CET", "CEST", "XYZ", "cdt", " -05 ", ""];
// Moments near DST switches (US and EU) and ordinary days, 2016-2027.
const DST_DAYS = ["2026-03-08", "2026-11-01", "2025-03-09", "2025-11-02", "2026-03-29", "2026-10-25", "2024-03-10", "2024-11-03"];
const pad2 = (n: number) => String(n).padStart(2, "0");
function randDay(): string {
  if (rnd() < 0.3) return pick(DST_DAYS);
  return `${int(2016, 2027)}-${pad2(int(1, 12))}-${pad2(int(1, 28))}`;
}
function randTs(): string {
  const r = rnd();
  if (r < 0.03) return pick(["", "garbage", "2026-13-40 99:99 (-05)", "2026-1-5 7:05", "2026-01-05T07:05:33 (CDT)", "2026/01/05 07:05 (-05)"]);
  const time = `${pad2(int(0, 23))}:${pad2(pick([0, 0, 15, 30, 45, int(0, 59)]))}${rnd() < 0.1 ? ":" + pad2(int(0, 59)) : ""}`;
  const z = pick(ZONES);
  return `${randDay()}${rnd() < 0.05 ? "T" : " "}${time}${z === "" ? "" : ` (${z})`}`;
}
const csvField = (s: string) => (/[",\n\r]/.test(s) || rnd() < 0.05 ? `"${s.replace(/"/g, '""')}"` : s);

type Cls = { class_key: string; title: string; instructor: string; length_min: number; air_epoch: number };
function randClasses(mod: typeof B.m): Cls[] {
  const n = int(0, 40);
  const out: Cls[] = [];
  for (let i = 0; i < n; i++) {
    const title = pick(TITLES), len = pick(LENGTHS);
    const air = int(1_450_000_000, 1_800_000_000);
    out.push({ class_key: mod.makeClassKey(air, len, title), title, instructor: pick(INSTRUCTORS), length_min: len, air_epoch: air });
  }
  return out;
}
const HEADER = ["Workout Timestamp", "Live/On-Demand", "Instructor Name", "Length (minutes)", "Fitness Discipline", "Type", "Title", "Class Timestamp", "Total Output"];
function fmtEpoch(sec: number, zone: string): string {
  // Writes an air time back as the CSV would, in a numeric offset or a zone name.
  if (/^[+-]?\d/.test(zone) || zone === "") {
    const off = zone === "" ? 0 : (() => { const m = /^([+-])?(\d{1,2}):?(\d{2})?$/.exec(zone.trim())!; return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) * 60; })();
    const d = new Date((sec + off) * 1000);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}${zone === "" ? "" : ` (${zone})`}`;
  }
  const tz = ({ CDT: "America/Chicago", CST: "America/Chicago", EDT: "America/New_York", EST: "America/New_York", PDT: "America/Los_Angeles", PST: "America/Los_Angeles" } as Record<string, string>)[zone] ?? "America/New_York";
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(sec * 1000)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute} (${zone})`;
}
function randCsv(classes: Cls[]): string {
  let header = [...HEADER];
  if (rnd() < 0.1) header = header.sort(() => rnd() - 0.5);              // columns in another order
  if (rnd() < 0.03) { const drop = pick(HEADER.slice(0, 8).filter((h) => h !== "Live/On-Demand" && h !== "Type")); header = header.filter((h) => h !== drop); stats.dropped = (stats.dropped ?? 0) + 1; }    // a column missing
  if (rnd() < 0.1) header = header.map((h) => (rnd() < 0.5 ? h.toUpperCase() : ` ${h} `));
  const rows: string[] = [header.map(csvField).join(",")];
  const n = int(0, 60);
  for (let i = 0; i < n; i++) {
    const c = classes.length && rnd() < 0.7 ? pick(classes) : null;
    const zone = pick(["-05", "-06", "CDT", "CST", "EDT", "EST", "PDT", "+01:00", ""]);
    const shift = rnd() < 0.6 ? 0 : pick([-3600, 3600, 1799, -1801, 5 * 3600, 6 * 3600, 11 * 3600, 13 * 3600, int(-50000, 50000)]);
    const rec: Record<string, string> = {
      "Workout Timestamp": rnd() < 0.05 ? "" : randTs(),
      "Live/On-Demand": pick(["On Demand", "Live"]),
      "Instructor Name": c && rnd() < 0.8 ? c.instructor : pick(INSTRUCTORS),
      "Length (minutes)": c && rnd() < 0.9 ? String(c.length_min) : pick(["20", "45", "x", "", "60"]),
      "Fitness Discipline": pick(["Cycling", "Cycling", "Cycling", "cycling ", "Strength", "Running", ""]),
      Type: "",
      Title: c && rnd() < 0.85 ? (rnd() < 0.2 ? c.title.toUpperCase() : c.title) : pick([...TITLES, ""]),
      "Class Timestamp": c && rnd() < 0.85 ? fmtEpoch(c.air_epoch + shift, zone) : randTs(),
      "Total Output": String(int(0, 900)),
    };
    let cells = header.map((h) => csvField(rec[h.trim().replace(/^./, (x) => x)] ?? rec[HEADER.find((x) => x.toLowerCase() === h.trim().toLowerCase()) ?? ""] ?? ""));
    if (rnd() < 0.03) cells = cells.slice(0, int(0, cells.length));       // a short row
    rows.push(cells.join(","));
    if (rnd() < 0.03) rows.push("");                                         // a blank line
  }
  const eol = pick(["\n", "\r\n", "\r", "\n"]);
  return (rnd() < 0.1 ? "﻿" : "") + rows.join(eol) + (rnd() < 0.5 ? eol : "");
}
const RULES = [
  { ord: 1, title_contains: "Power Zone Max", type: "PZMax" },
  { ord: 2, title_contains: "Power Zone Endurance", type: "PZE" },
  { ord: 3, title_contains: "Power Zone", type: "PZ" },
  { ord: 4, title_contains: "FTP", type: "FTP" },
  { ord: 5, title_contains: "", type: "Blank" },
];

// ---------- run ----------
for (let i = 0; i < N; i++) {
  const classes = randClasses(B.m);
  const csv = randCsv(classes);
  same("readCsvRides", csv, () => B.m.readCsvRides(csv), () => P.m.readCsvRides(csv));
  let parsed: unknown = null;
  try { parsed = B.m.readCsvRides(csv); } catch { /* missing column */ }
  if (parsed) {
    const pad = pick([0, 0, 3600, 86400]);
    same("classSpans", { pad }, () => B.m.classSpans((parsed as any).rides, pad), () => P.m.classSpans((parsed as any).rides, pad));
    { const r = B.m.matchParsed(parsed, classes, B.m.typeClassifier(RULES)); for (const k of ["cycling","matched","viaUtc","guessed"]) stats[k] = (stats[k] ?? 0) + r[k]; stats.misses = (stats.misses ?? 0) + r.misses.length; stats.rides = (stats.rides ?? 0) + r.rides.length; stats.named = (stats.named ?? 0) + (parsed as any).rides.filter((x: any) => /\([A-Za-z]/.test(x.classTs)).length; }
    same("matchParsed", { csv, classes }, () => B.m.matchParsed(parsed, classes, B.m.typeClassifier(RULES)), () => P.m.matchParsed(parsed, classes, P.m.typeClassifier(RULES)));
  }
  same("parseCsv", csv, () => B.m.parseCsv(csv), () => P.m.parseCsv(csv));
  for (let k = 0; k < 5; k++) {
    const ts = randTs();
    same("tsToEpoch", ts, () => B.m.tsToEpoch(ts), () => P.m.tsToEpoch(ts));
    const t = pick(TITLES) + (rnd() < 0.3 ? pick(["", " ", "–", "Ç", "  x"]) : "");
    same("normalizeTitle", t, () => B.m.normalizeTitle(t), () => P.m.normalizeTitle(t));
    same("looseTitle", t, () => B.m.looseTitle(t), () => P.m.looseTitle(t));
    const e = int(1_400_000_000, 1_900_000_000), len = pick(LENGTHS);
    same("makeClassKey", [e, len, t], () => B.m.makeClassKey(e, len, t), () => P.m.makeClassKey(e, len, t));
    same("snapEpoch", e, () => B.m.snapEpoch(e), () => P.m.snapEpoch(e));
    same("typeClassifier", t, () => B.m.typeClassifier(RULES)(t), () => P.m.typeClassifier(RULES)(t));
    const tz = pick(["America/Chicago", "America/New_York", "Europe/London", "Pacific/Honolulu", "Etc/UTC", "Asia/Kolkata"]);
    same("tzOffset", [e, tz], () => B.d.tzOffset(e, tz), () => P.d.tzOffset(e, tz));
    const day = rnd() < 0.05 ? pick(["", "2026-2-3", "x", "2026-02-30"]) : randDay();
    same("dayStart", [day, tz], () => B.d.dayStart(day, tz), () => P.d.dayStart(day, tz));
    same("dayStart(default)", day, () => B.d.dayStart(day), () => P.d.dayStart(day));
    const day2 = rnd() < 0.2 ? null : randDay(), day1 = rnd() < 0.2 ? null : randDay();
    same("countWindow", [day1, day2], () => B.d.countWindow(day1, day2), () => P.d.countWindow(day1, day2));
    const win = B.d.countWindow(day1, day2);
    same("inWindow", [win, e], () => B.d.inWindow(win, e), () => P.d.inWindow(win, e));
    const n = int(-400, 400);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) same("addDays", [day, n], () => B.d.addDays(day, n), () => P.d.addDays(day, n));
    const w = pick([0, 6, 9, 3]);
    same("programWeek1", [day2, w], () => B.d.programWeek1(day2, w), () => P.d.programWeek1(day2, w));
  }
}
same("RPZ_TZ", null, () => B.d.RPZ_TZ, () => P.d.RPZ_TZ);

let total = 0;
for (const [k, v] of Object.entries(counts)) { console.log(`${String(v).padStart(7)}  ${k}`); if (!k.includes("(")) total += v; }
console.log("rides across all files:", JSON.stringify(stats));
console.log(`${total} comparisons, ${diffs.length ? diffs.length + "+ differences" : "no differences"}`);
for (const d of diffs) console.log("\n" + d);
process.exit(diffs.length ? 1 : 0);
