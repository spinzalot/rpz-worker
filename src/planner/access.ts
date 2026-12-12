// Who may use the planner. Sign-in is RPZ Challenges' own: the page sends the "rpz1." session it got from
// /rpz/api's signin (shared with the beta page, same origin) as "Authorization: Bearer rpz1....".
// Checking it is one HMAC (src/rpz/session.ts); the allowlist is planner_admins, keyed by the session's riderId.
import { verifySession, type Who } from '../rpz/session';

export class Denied extends Error {
  constructor(readonly status: 401 | 403, message: string, readonly who?: Who) { super(message); }
}

/** The signed-in user from the Authorization header, or a 401. */
export async function sessionFrom(header: string | undefined, secret: string | undefined): Promise<Who> {
  const m = /^Bearer\s+(rpz1\.[A-Za-z0-9_.-]{10,2000})$/.exec(header || '');
  if (!m) throw new Denied(401, 'Please sign in.');
  try { return await verifySession(m[1], secret); } catch (e) {
    throw new Denied(401, e instanceof Error && e.message === 'SIGNIN_EXPIRED' ? 'SIGNIN_EXPIRED' : 'Please sign in.');
  }
}
