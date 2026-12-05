// Beta feedback: a rider's note to the app's admins. Stored in D1 (newest 50 shown to admins); when the
// FEEDBACK_WEBHOOK secret (a Discord channel webhook URL) is set, also posted there.
import { UserError } from './errors';

export const FEEDBACK_MAX = 2000, FEEDBACK_PER_DAY = 5;

export async function sendFeedback(db: D1Database, riderId: string, username: string, message: unknown, context: unknown,
                                   webhook: string | undefined, fetcher: typeof fetch = fetch) {
  const msg = String(message ?? '').trim().slice(0, FEEDBACK_MAX);
  const ctx = String(context ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (msg.length < 3) throw new UserError('Write a few words first.');
  const since = new Date(Date.now() - 86400e3).toISOString();
  const now = new Date().toISOString();
  // One trip: count my last day's notes (index feedback_by_rider), then insert unless I'm at the limit.
  const [count] = await db.batch([
    db.prepare('SELECT count(*) AS n FROM feedback WHERE rider_id = ? AND created_at >= ?').bind(riderId, since),
    db.prepare(`INSERT INTO feedback (rider_id, username, message, context, created_at)
                SELECT ?, ?, ?, ?, ? WHERE (SELECT count(*) FROM feedback WHERE rider_id = ? AND created_at >= ?) < ?`)
      .bind(riderId, username, msg, ctx, now, riderId, since, FEEDBACK_PER_DAY),
  ]);
  if (Number((count.results[0] as { n: number }).n) >= FEEDBACK_PER_DAY)
    throw new UserError('Thanks! That\'s ' + FEEDBACK_PER_DAY + ' notes today, the most for one day. Send more tomorrow, or post in Discord.');
  let posted = false;
  if (webhook && /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//.test(webhook)) {
    try {
      const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 4000);
      const text = '📝 **Feedback from ' + (username || 'a rider') + '**\n' + msg + (ctx ? '\n-# ' + ctx : '');
      const res = await fetcher(webhook, { method: 'POST', signal: ac.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: text.slice(0, 1990), allowed_mentions: { parse: [] } }) });
      clearTimeout(t); posted = res.ok;
    } catch (e) { /* stored anyway: admins see it in the app */ }
  }
  return { sent: true, posted };
}

/** An admin deletes one note (a rider asked, or it's spam); returns the list. */
export async function deleteFeedback(db: D1Database, id: unknown) {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) throw new UserError('Which note?');
  await db.prepare('DELETE FROM feedback WHERE id = ?').bind(n).run();
  return listFeedback(db);
}

export async function listFeedback(db: D1Database) {
  const r = await db.prepare('SELECT id, username, message, context, created_at FROM feedback ORDER BY id DESC LIMIT 50').all();
  return { feedback: r.results };
}
