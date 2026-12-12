// The catalog the planner page and its engine load: HANDOFF.md "The data contract", unchanged.
// { version: 2, snapshot, classes: [{ id, title, instructor, min, type, aired, tss, zoneSec, seg, purged, lang }],
//   programs: [{ slug, name, start, days, weeks, rides: [{ week, day, id }] }] }
// About 1,500 classes (~700 KB), so it's built as a string: zone_sec and seg are stored as JSON text by the
// refresh script and spliced in as they are (no parse, no re-serialize), to stay inside the CPU budget.
import { pqb, plannerBatch, type PlannerClassRow, type PlannerProgramRow, type PlannerRideRow } from './db';

// Guards, far above today's sizes (1,500 classes, 29 programs, ~1,000 program rides).
const MAX_CLASSES = 10_000, MAX_PROGRAMS = 500, MAX_RIDES = 50_000;

export const catalogQueries = () => [
  pqb.selectFrom('planner_classes').selectAll().orderBy('seq').limit(MAX_CLASSES),
  pqb.selectFrom('planner_programs').selectAll().orderBy('seq').limit(MAX_PROGRAMS),
  pqb.selectFrom('planner_program_rides').selectAll().orderBy('slug').orderBy('pos').limit(MAX_RIDES),
] as const;

const j = JSON.stringify;
/** Stored JSON arrays go out as they are; anything that isn't an array (never written by the refresh) is null. */
const arr = (s: string | null) => (s && s.startsWith('[') && s.endsWith(']') ? s : 'null');

export function classJson(c: PlannerClassRow): string {
  return `{"id":${j(c.id)},"title":${j(c.title)},"instructor":${j(c.instructor)},"min":${j(c.min)},"type":${j(c.type)},` +
    `"aired":${j(c.aired)},"tss":${j(c.tss ?? null)},"zoneSec":${arr(c.zone_sec)},"seg":${arr(c.seg)},` +
    `"purged":${c.purged ? 'true' : 'false'},"lang":${j(c.lang ?? null)}}`;
}

export function catalogJson(snapshot: string, classes: PlannerClassRow[], programs: PlannerProgramRow[], rides: PlannerRideRow[]): string {
  const bySlug = new Map<string, string[]>();
  for (const r of rides) {
    let list = bySlug.get(r.slug);
    if (!list) bySlug.set(r.slug, list = []);
    list.push(`{"week":${r.week},"day":${j(r.day)},"id":${j(r.class_id ?? null)}}`);
  }
  const progs = programs.map((p) => `{"slug":${j(p.slug)},"name":${j(p.name)},"start":${j(p.start)},` +
    `"days":${j(p.days ? p.days.split(',') : [])},"weeks":${p.weeks},"rides":[${(bySlug.get(p.slug) || []).join(',')}]}`);
  return `{"version":2,"snapshot":${j(snapshot)},"classes":[${classes.map(classJson).join(',')}],"programs":[${progs.join(',')}]}`;
}

/** Reads the three catalog tables in one round trip and builds the JSON. */
export async function buildCatalog(db: D1Database, snapshot: string) {
  const { rows: [classes, programs, rides], rowsRead } = await plannerBatch(db, catalogQueries());
  return { body: catalogJson(snapshot, classes, programs, rides), rowsRead, counts: { classes: classes.length, programs: programs.length, rides: rides.length } };
}
