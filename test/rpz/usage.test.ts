import { describe, it, expect, beforeAll } from 'vitest';
import { env } from 'cloudflare:workers';
import { recordUsage, usageReport, importCloudflare } from '../../src/rpz/usage';
import type { RpzEnv } from '../../src/rpz/api';
import { seed, ME, BUDDY } from './fixture';

const e = env as unknown as RpzEnv;
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
const day = new Date().toISOString().slice(0, 10);

beforeAll(() => seed(e.RPZ_DB));

describe('usage', () => {
  it('tallies requests per day and action, and counts active riders', async () => {
    await recordUsage(e.RPZ_DB, { action: 'boot', rider: ME, trips: 1, read: 40, written: 1, ms: 30, error: false });
    await recordUsage(e.RPZ_DB, { action: 'boot', rider: ME, trips: 1, read: 60, written: 1, ms: 50, error: true });
    await recordUsage(e.RPZ_DB, { action: 'progress', rider: BUDDY, trips: 1, read: 200, written: 0, ms: 80, error: false });
    const r = await usageReport(e.RPZ_DB);
    expect(r.days[0]).toMatchObject({ day, requests: 3, errors: 1, rows_read: 300, rows_written: 2, riders: 2 });
    expect(r.actions.find((a) => a.action === 'boot')).toMatchObject({ requests: 2, rows_read: 100, ms: 80 });
    expect(r.riders30).toBe(2);
    expect(r.since).toBe(day);
    expect(r.ridersTotal).toBeGreaterThanOrEqual(2);
  });

  it('imports Cloudflare daily totals, merged by day', async () => {
    await expect(importCloudflare({ RPZ_DB: e.RPZ_DB })).rejects.toThrow('NO_TOKEN');
    const fake = (async (_u: string, init?: RequestInit) => {
      expect(String((init!.headers as Record<string, string>).Authorization)).toBe('Bearer T');
      return json({ data: { viewer: { accounts: [{
        d1: [{ sum: { readQueries: 50, writeQueries: 5, rowsRead: 900, rowsWritten: 12 }, dimensions: { date: '2026-11-20' } }],
        w: [{ sum: { requests: 70, errors: 1 }, dimensions: { date: '2026-11-20' } }, { sum: { requests: 30, errors: 0 }, dimensions: { date: day } }],
      }] } } });
    }) as unknown as typeof fetch;
    expect(await importCloudflare({ RPZ_DB: e.RPZ_DB, CF_ANALYTICS_TOKEN: 'T', CF_ACCOUNT_ID: 'a', CF_D1_ID: 'd' }, fake)).toEqual({ days: 2 });
    const r = await usageReport(e.RPZ_DB);
    expect(r.days.find((d) => d.day === day)).toMatchObject({ requests: 3, cf_requests: 30 });
    if (new Date(day) <= new Date(Date.parse('2026-11-20') + 31 * 864e5)) {
      expect(r.days.find((d) => d.day === '2026-11-20')).toMatchObject({ cf_requests: 70, cf_rows_read: 900, cf_errors: 1 });
    }
  });
});
