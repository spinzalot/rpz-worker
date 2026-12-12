// The RPZ Planner API: GET routes under /planner/api, for the page at spinzalot.github.io/rpzplanner.
// Every route: 401 when signed out, 403 when not in planner_admins. Each request is one D1 round trip:
// the allowlist row and the catalog's version (2-3 rows); the catalog itself is built only when the
// Cache API has no copy of the current version (HANDOFF.md "Suggested D1 design").
import { Hono, type Context } from 'hono';
import { pqb, plannerBatch } from './db';
import { buildCatalog } from './catalog';
import { sessionFrom, Denied } from './access';
import type { Who } from '../rpz/session';

export interface PlannerEnv {
  PLANNER_DB: D1Database;
  PLANNER_ENABLED: string;
  ALLOWED_ORIGINS: string;
  SESSION_SECRET?: string;
}
type C = Context<{ Bindings: PlannerEnv }>;

const CACHE_BASE = 'https://rpz-cache.internal/planner/catalog/';

/** The version a catalog is cached and tagged by: the snapshot plus when it was loaded, since a refresh can
 *  add a program without changing any class's updated_at. Only characters an ETag may hold. */
export const catalogTag = (snapshot: string, loadedAt: string) => `"${(snapshot + '@' + loadedAt).replace(/[^\x21\x23-\x7e]/g, '_')}"`;

/** Signs in, then reads the allowlist row and the catalog's meta in one batch. */
async function admitted(c: C): Promise<{ who: Who; meta: Record<string, string> }> {
  const who = await sessionFrom(c.req.header('authorization'), c.env.SESSION_SECRET);
  const { rows: [admin, meta] } = await plannerBatch(c.env.PLANNER_DB, [
    pqb.selectFrom('planner_admins').select('rider_id').where('rider_id', '=', who.riderId).limit(1),
    pqb.selectFrom('planner_meta').select(['key', 'value']).where('key', 'in', ['snapshot', 'loaded_at']).limit(2),
  ] as const);
  if (!admin.length) throw new Denied(403, 'The planner is open to its program designers only.', who);
  return { who, meta: Object.fromEntries(meta.map((m) => [m.key, m.value])) };
}

export function plannerApi() {
  const app = new Hono<{ Bindings: PlannerEnv }>();

  app.use('*', async (c, next) => {
    if (c.env.PLANNER_ENABLED !== 'true') return c.notFound();
    const origin = c.req.header('origin') || '';
    const allowed = (c.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).includes(origin);
    if (c.req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: allowed ? {
        'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET',
        'Access-Control-Allow-Headers': 'Authorization, If-None-Match', 'Access-Control-Max-Age': '86400', Vary: 'Origin',
      } : { Vary: 'Origin' } });
    }
    await next();
    if (!c.res.headers.has('Cache-Control')) c.res.headers.set('Cache-Control', 'no-store');
    c.res.headers.append('Vary', 'Origin');
    if (allowed) {
      c.res.headers.set('Access-Control-Allow-Origin', origin);
      c.res.headers.set('Access-Control-Expose-Headers', 'ETag');
    }
  });

  app.onError((err, c) => {
    if (err instanceof Denied) {
      return c.json({ ok: false, error: err.message, ...(err.who ? { riderId: err.who.riderId, name: err.who.name } : {}) }, err.status);
    }
    console.error('planner api', c.req.path, err instanceof Error ? err.message : String(err));   // errors only
    return c.json({ ok: false, error: 'Something went wrong.' }, 500);
  });

  // Am I a planner admin? 200 when yes (with the loaded snapshot, so the page can tell if its copy is current).
  app.get('/me', async (c) => {
    const { who, meta } = await admitted(c);
    return c.json({ ok: true, allowed: true, riderId: who.riderId, name: who.name, snapshot: meta.snapshot ?? null });
  });

  // The class catalog: HANDOFF.md's contract as is (no { ok, data } wrapper).
  app.get('/catalog', async (c) => {
    const { meta } = await admitted(c);
    if (!meta.snapshot || !meta.loaded_at) return c.json({ ok: false, error: 'No class data is loaded yet.' }, 503);
    const tag = catalogTag(meta.snapshot, meta.loaded_at);
    const headers = { 'Content-Type': 'application/json; charset=utf-8', ETag: tag, 'Cache-Control': 'private, no-cache' };
    const ifNone = c.req.header('if-none-match') || '';
    if (ifNone.split(',').some((t) => t.trim().replace(/^W\//, '') === tag)) return new Response(null, { status: 304, headers });

    const key = CACHE_BASE + encodeURIComponent(tag);
    const hit = await caches.default.match(key);
    if (hit) return new Response(hit.body, { headers: { ...headers, 'X-Planner-Cache': 'hit' } });

    const t0 = Date.now();
    const built = await buildCatalog(c.env.PLANNER_DB, meta.snapshot);
    // One line per build (rare: once per version per Cloudflare location), for the cost figures.
    console.log(JSON.stringify({ planner: 'catalog build', rowsRead: built.rowsRead, ...built.counts,
      bytes: built.body.length, ms: Date.now() - t0 }));
    const put = caches.default.put(key, new Response(built.body, { headers: { 'Content-Type': headers['Content-Type'],
      'Cache-Control': 'public, max-age=2592000' } })).catch(() => { /* no cache here: next request builds again */ });
    try { c.executionCtx.waitUntil(put); } catch { await put; }
    return new Response(built.body, { headers: { ...headers, 'X-Planner-Cache': 'build' } });
  });

  app.all('*', (c) => c.json({ ok: false, error: 'Unknown request.' }, 404));
  return app;
}
