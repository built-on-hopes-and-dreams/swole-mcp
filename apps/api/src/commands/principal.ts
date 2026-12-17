import { AGENT_SCOPES, UNNAMED_AGENT } from '@swole/shared';
import type { AuthClaims } from '../auth/verify.js';
import { isAgentToken } from '../auth/plugin.js';
import type { Principal } from './runner.js';
import type { CommandStore } from './store.js';

/** How often an agent's "last used" time is written (it shows on Connected agents). */
const TOUCH_EVERY_MS = 60_000;

/**
 * Who a verified token acts for. The app's own session has every permission. An agent has what
 * the user granted it on consent, looked up on every request, so a change or a disconnect counts
 * at once; with no grant on record it gets nothing (null).
 */
export function principals(store: CommandStore, o: { clock?: () => number; onTouchError?: (e: unknown) => void } = {}) {
  const clock = o.clock ?? Date.now;
  const touched = new Map<string, number>();
  return async (claims: AuthClaims): Promise<Principal | null> => {
    if (!isAgentToken(claims)) return { userId: claims.sub, clientId: null, clientName: 'Swole app', scopes: AGENT_SCOPES, firstParty: true };
    const clientId = claims.client_id!;
    const access = await store.access(claims.sub, clientId);
    if (!access) return null;
    const key = `${claims.sub}:${clientId}`;
    const now = clock();
    if (now - (touched.get(key) ?? 0) > TOUCH_EVERY_MS) {
      touched.set(key, now);
      // Best effort: a failed write here must not fail the agent's call, but it is logged.
      store.touchAccess(claims.sub, clientId, new Date(now).toISOString()).catch((e: unknown) => {
        touched.delete(key);
        o.onTouchError?.(e);
      });
    }
    return {
      userId: claims.sub,
      clientId,
      // The name every record of this agent's work carries: its change log, its versions (sync_by) and the app's live tags.
      clientName: access.clientName || UNNAMED_AGENT,
      scopes: access.scopes.includes('read') ? access.scopes : ['read', ...access.scopes],
      firstParty: false,
    };
  };
}
export type ResolvePrincipal = ReturnType<typeof principals>;
