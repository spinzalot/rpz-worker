import { it, expect, beforeAll } from 'vitest';
import { env } from 'cloudflare:workers';
import { sendFeedback, listFeedback, deleteFeedback, FEEDBACK_PER_DAY } from '../../src/rpz/feedback';
import type { RpzEnv } from '../../src/rpz/api';
import { seed, ME } from './fixture';
const e = env as unknown as RpzEnv;
const HOOK = 'https://discord.com/api/webhooks/1/abc';
beforeAll(async () => { await seed(e.RPZ_DB); });

it('stores a note, posts it to the webhook without pings, and lists it newest first', async () => {
  const calls: { url: string; body: { content: string; allowed_mentions: unknown } }[] = [];
  const fake = (async (url: string, init: RequestInit) => { calls.push({ url, body: JSON.parse(String(init.body)) }); return new Response('', { status: 204 }); }) as unknown as typeof fetch;
  const r = await sendFeedback(e.RPZ_DB, ME, 'spinzalot', '  The tiles look great @everyone  ', 'Progress · CW-PZ · iPhone', HOOK, fake);
  expect(r).toEqual({ sent: true, posted: true });
  expect(calls[0].url).toBe(HOOK);
  expect(calls[0].body.allowed_mentions).toEqual({ parse: [] });
  expect(calls[0].body.content).toContain('Feedback from spinzalot');
  expect(calls[0].body.content).toContain('The tiles look great');
  await sendFeedback(e.RPZ_DB, ME, 'spinzalot', 'Second note', '', undefined);
  const list = (await listFeedback(e.RPZ_DB)).feedback as { message: string; context: string }[];
  expect(list.map((x) => x.message)).toEqual(['Second note', 'The tiles look great @everyone']);
  expect(list[1].context).toBe('Progress · CW-PZ · iPhone');
});

it('is saved even when the webhook fails, refuses empty notes, and caps notes per day', async () => {
  const broken = (async () => { throw new Error('down'); }) as unknown as typeof fetch;
  expect(await sendFeedback(e.RPZ_DB, ME, 'spinzalot', 'Third', '', HOOK, broken)).toEqual({ sent: true, posted: false });
  await expect(sendFeedback(e.RPZ_DB, ME, 'spinzalot', ' ', '', undefined)).rejects.toThrow('Write a few words');
  for (let i = 3; i < FEEDBACK_PER_DAY; i++) await sendFeedback(e.RPZ_DB, ME, 'spinzalot', 'note ' + i, '', undefined);
  await expect(sendFeedback(e.RPZ_DB, ME, 'spinzalot', 'one too many', '', undefined)).rejects.toThrow('most for one day');
  expect(((await listFeedback(e.RPZ_DB)).feedback as unknown[]).length).toBe(FEEDBACK_PER_DAY);
  // a non-Discord URL is never called
  let called = false;
  const spy = (async () => { called = true; return new Response(''); }) as unknown as typeof fetch;
  await e.RPZ_DB.prepare('DELETE FROM feedback').run();
  await sendFeedback(e.RPZ_DB, ME, 'spinzalot', 'hello there', '', 'https://example.com/hook', spy);
  expect(called).toBe(false);
});

// Through the real request route (the list of allowed actions included), signed in with a session.
import { rpzApi } from '../../src/rpz/api';
import { signSession } from '../../src/rpz/session';
it('the feedback and adminFeedback requests reach their handlers', async () => {
  const app = rpzApi((async () => ({ sub: '111', email: '', name: 'x' })) as never);
  const token = await signSession({ provider: 'google', subject: '111', name: 'Jim', riderId: ME }, e.SESSION_SECRET);
  const call = async (body: Record<string, unknown>) => (await app.request('/', { method: 'POST', body: JSON.stringify({ ...body, token }) }, e)).json<any>();
  await e.RPZ_DB.prepare('DELETE FROM feedback').run();
  const r = await call({ action: 'feedback', message: 'Through the route', context: 'test' });
  expect(r.ok, r.error).toBe(true);
  expect(r.data.sent).toBe(true);
  const a = await call({ action: 'adminFeedback' });
  // ME may or may not be an admin in the fixture: either the list, or the admins-only answer, never "Unknown request."
  expect(a.ok ? a.data.feedback[0].message : a.error).toMatch(/Through the route|Admins only/);
});

// Every action the switch handles must be allowed (an action missing from ACTIONS is turned away as "Unknown request.").
it('no handled action is missing from the allowed list', async () => {
  const app = rpzApi((async () => ({ sub: '111', email: '', name: 'x' })) as never);
  for (const action of ['feedback', 'adminFeedback', 'adminFeedbackDelete', 'powerSave', 'savePower', 'powerTrace', 'adminUsage', 'adminCfImport', 'groupRide']) {
    const r = await (await app.request('/', { method: 'POST', body: JSON.stringify({ action, token: 'rpz1.x.y' }) }, e)).json<any>();
    expect(r.error, action).not.toBe('Unknown request.');
  }
});

it('an admin deletes one note; others stay; a bad id is refused', async () => {
  await e.RPZ_DB.prepare('DELETE FROM feedback').run();
  await sendFeedback(e.RPZ_DB, ME, 'spinzalot', 'keep me', '', undefined);
  await sendFeedback(e.RPZ_DB, ME, 'spinzalot', 'delete me', '', undefined);
  const list = (await listFeedback(e.RPZ_DB)).feedback as { id: number; message: string }[];
  const after = (await deleteFeedback(e.RPZ_DB, list.find((x) => x.message === 'delete me')!.id)).feedback as { message: string }[];
  expect(after.map((x) => x.message)).toEqual(['keep me']);
  await expect(deleteFeedback(e.RPZ_DB, 'x')).rejects.toThrow('Which note');
});
