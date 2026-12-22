import type { z } from 'zod';
import { ACCOUNT_DELETED, apiErrorSchema, commandErrorSchema } from '@swole/shared';

export class ApiError extends Error {
  /**
   * status 0 = never reached the server (offline). `code` is the API's machine-readable reason;
   * for a command it is the command error (`stale`, `conflict`, ...) and `detail` says more.
   */
  constructor(public status: number, message: string, public code?: string, public detail?: Record<string, unknown>) {
    super(message);
  }
}

/** The session a call is made with: its access token and the user it belongs to, read together. */
export type CallSession = { token: string; userId: string } | 'offline' | 'signed-out';

export interface ApiDeps {
  baseUrl: string;
  /** The current session (supabase-js refreshes the token if needed); 'offline' when a refresh failed for a transient reason. */
  session: () => Promise<CallSession>;
  /** Who is signed in now (the session store). */
  signedInUser: () => string | null;
  /** Marks the account deleted on this phone (data/forget.ts). */
  forgetAccount: (userId: string) => void;
  signOut: () => Promise<void>;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
}

/**
 * The API call (api/client.ts wires it): attaches the session's access token; a 401 means that
 * session is dead server-side → sign out (router redirects).
 *
 * A 401 is about the session the call was made with, so it acts on the user whose token made the
 * call, read with the token before the call goes out, never on whoever is signed in when the answer
 * comes: a late 401 for an account signed out since (another account signed in meanwhile) marks that
 * account and leaves the one signed in now, its sign-in and its unsynced data alone.
 */
export function createApi(deps: ApiDeps) {
  return async function api<S extends z.ZodType>(path: string, schema: S, init?: RequestInit): Promise<z.infer<S>> {
    const session = await deps.session();
    // Refresh failed for a transient reason (offline): keep the user, let the query retry.
    if (session === 'offline') throw new ApiError(0, 'Offline');
    if (session === 'signed-out') {
      await deps.signOut();
      throw new ApiError(401, 'Not signed in');
    }
    const res = await deps
      .fetch(`${deps.baseUrl}${path}`, {
        ...init,
        headers: {
          ...init?.headers,
          ...(init?.body ? { 'Content-Type': 'application/json' } : null),
          Authorization: `Bearer ${session.token}`,
          Accept: 'application/json',
        },
      })
      .catch(() => {
        throw new ApiError(0, "Can't reach Swole right now. Check your connection.");
      });
    if (res.status === 401) {
      // The server has no account rows for this sign-in: deleted (from another device, or this one), or
      // briefly missing (a database cutover). Its data leaves this phone; signing in again opens it anew
      // from the server (data/forget.ts).
      const gone = apiErrorSchema.safeParse(await res.json().catch(() => null)).data?.code === ACCOUNT_DELETED;
      if (gone) deps.forgetAccount(session.userId);
      // Signed out already when another account is signed in now, or nobody is.
      if (deps.signedInUser() === session.userId) await deps.signOut();
      throw new ApiError(401, gone ? 'This account was deleted' : 'Session expired', gone ? ACCOUNT_DELETED : undefined);
    }
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const err = apiErrorSchema.safeParse(body).data;
      if (err) throw new ApiError(res.status, err.message, err.code);
      const cmd = commandErrorSchema.safeParse(body).data;
      throw new ApiError(res.status, cmd?.message ?? res.statusText, cmd?.error, cmd?.detail);
    }
    return schema.parse(body);
  };
}
