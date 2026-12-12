// Database access for the RPZ Planner (PLANNER_DB). Same approach as src/rpz/db.ts: Kysely only builds the
// SQL, and every request sends its queries in ONE D1 batch. This batch also returns D1's rows-read count,
// which the catalog build logs (Sean asks for cost figures with every MR).
import { Kysely, DummyDriver, SqliteAdapter, SqliteIntrospector, SqliteQueryCompiler, type Compilable } from 'kysely';

export interface PlannerClassRow {
  seq: number; id: string; title: string; instructor: string; min: number; type: string;
  aired: string | null; tss: number | null; zone_sec: string | null; seg: string | null; purged: number; lang: string | null;
}
export interface PlannerProgramRow { slug: string; name: string; start: string | null; days: string; weeks: number; seq: number }
export interface PlannerRideRow { slug: string; pos: number; week: number; day: string; class_id: string | null }

export interface PlannerDatabase {
  planner_classes: PlannerClassRow;
  planner_programs: PlannerProgramRow;
  planner_program_rides: PlannerRideRow;
  planner_meta: { key: string; value: string };
  planner_admins: { rider_id: string; name: string; added_on: string | null };
}

/** Query builder only: it compiles SQL and never connects anywhere itself. */
export const pqb = new Kysely<PlannerDatabase>({
  dialect: {
    createAdapter: () => new SqliteAdapter(),
    createDriver: () => new DummyDriver(),
    createIntrospector: (db) => new SqliteIntrospector(db),
    createQueryCompiler: () => new SqliteQueryCompiler(),
  },
});

type Rows<Q> = Q extends Compilable<infer R> ? R[] : never;

/** Runs the queries in one D1 batch; returns each query's rows, in order, and the rows D1 read in all. */
export async function plannerBatch<const Q extends readonly Compilable<unknown>[]>(
  db: D1Database, queries: Q,
): Promise<{ rows: { [K in keyof Q]: Rows<Q[K]> }; rowsRead: number }> {
  const results = await db.batch(queries.map((q) => {
    const c = q.compile();
    return db.prepare(c.sql).bind(...(c.parameters as unknown[]));
  }));
  return {
    rows: results.map((r) => r.results) as { [K in keyof Q]: Rows<Q[K]> },
    rowsRead: results.reduce((n, r) => n + (r.meta?.rows_read ?? 0), 0),
  };
}
