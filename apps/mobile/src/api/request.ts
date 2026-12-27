import type { z } from 'zod';
import { ACCOUNT_DELETED, PROTOCOL_HEADER, SYNC_PROTOCOL, UPGRADE_REQUIRED, apiErrorSchema, commandErrorSchema } from '@swole/shared';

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
  /** The session with a new token from the sign-in server: 'signed-out' only when that server says it is over. */
  renew: () => Promise<CallSession>;
  /** Who is signed in now (the session store). */
  signedInUser: () => string | null;
  /** Marks the account deleted on this phone (data/forget.ts). */
  forgetAccount: (userId: string) => void;
  signOut: () => Promise<void>;
  /** The server is too new for this app (ADR 0085): only an update helps. */
  outdated: () => void;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
}

/**
 * The API call (api/client.ts wires it): attaches the session's access token. A 401 says that token won't
 * do, not that the session is over (the phone's clock may be off, or the token ran out on the way to a server
 * that had to wake): the call is made once more with a new one. Only the sign-in server refusing to give one
 * signs out (ADR 0072); an API that refuses a new token too is an error like any other, and the user stays.
 *
 * A 401 is about the session the call was made with, so it acts on the user whose token made the
 * call, read with the token before the call goes out, never on whoever is signed in when the answer
 * comes: a late 401 for an account signed out since (another account signed in meanwhile) marks that
 * account and leaves the one signed in now, its sign-in and its unsynced data alone.
 */
export function createApi(deps: ApiDeps) {
  const send = (path: string, token: string, init?: RequestInit) =>
    deps
      .fetch(`${deps.baseUrl}${path}`, {
        ...init,
        headers: {
          ...init?.headers,
          ...(init?.body ? { 'Content-Type': 'application/json' } : null),
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          [PROTOCOL_HEADER]: String(SYNC_PROTOCOL),
        },
      })
      .catch(() => {
        throw new ApiError(0, "Can't reach Swole right now. Check your connection.");
      });
  /** Why a 401 refused, when the API gives a code. */
  const refusal = async (res: Response) => (res.status === 401 ? apiErrorSchema.safeParse(await res.json().catch(() => null)).data?.code : undefined);

  return async function api<S extends z.ZodType>(path: string, schema: S, init?: RequestInit): Promise<z.infer<S>> {
    const session = await deps.session();
    // Refresh failed for a transient reason (offline): keep the user, let the query retry.
    if (session === 'offline') throw new ApiError(0, 'Offline');
    if (session === 'signed-out') {
      await deps.signOut();
      throw new ApiError(401, 'Not signed in');
    }
    let res = await send(path, session.token, init);
    let code = await refusal(res);
    if (res.status === 401 && code !== ACCOUNT_DELETED && deps.signedInUser() === session.userId) {
      // Another call may have got a new token meanwhile: that one will do.
      const now = await deps.session();
      const fresh = typeof now === 'object' && now.token !== session.token ? now : await deps.renew();
      if (fresh === 'offline') throw new ApiError(0, 'Offline');
      if (fresh === 'signed-out') {
        if (deps.signedInUser() === session.userId) await deps.signOut();
        throw new ApiError(401, 'Session expired');
      }
      // Someone else signed in while this was out: the call was the other account's.
      if (fresh.userId !== session.userId) throw new ApiError(401, 'Signed out');
      res = await send(path, fresh.token, init);
      code = await refusal(res);
    }
    if (res.status === 401) {
      // The server has no account rows for this sign-in: deleted (from another device, or this one), or
      // briefly missing (a database cutover). Its data leaves this phone; signing in again opens it anew
      // from the server (data/forget.ts).
      if (code === ACCOUNT_DELETED) {
        deps.forgetAccount(session.userId);
        // Signed out already when another account is signed in now, or nobody is.
        if (deps.signedInUser() === session.userId) await deps.signOut();
        throw new ApiError(401, 'This account was deleted', ACCOUNT_DELETED);
      }
      throw new ApiError(401, "Swole didn't accept your sign-in. Try again in a moment.");
    }
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const err = apiErrorSchema.safeParse(body).data;
      if (res.status === 426 && err?.code === UPGRADE_REQUIRED) deps.outdated();
      if (err) throw new ApiError(res.status, err.message, err.code);
      const cmd = commandErrorSchema.safeParse(body).data;
      throw new ApiError(res.status, cmd?.message ?? res.statusText, cmd?.error, cmd?.detail);
    }
    return schema.parse(body);
  };
}
