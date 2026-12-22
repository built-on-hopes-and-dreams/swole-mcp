import type { z } from 'zod';
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import {
  ACCOUNT_DELETED,
  apiErrorSchema,
  commandErrorSchema,
  commandOutputSchema,
  commandPath,
  type CommandInput,
  type CommandName,
  type CommandOutput,
} from '@swole/shared';
import { signOut, useSession } from '../auth/session';
import { forgetAccount } from '../data/forget';
import { supabase } from '../auth/supabase';
import { env } from '../lib/env';

export class ApiError extends Error {
  /**
   * status 0 = never reached the server (offline). `code` is the API's machine-readable reason;
   * for a command it is the command error (`stale`, `conflict`, ...) and `detail` says more.
   */
  constructor(public status: number, message: string, public code?: string, public detail?: Record<string, unknown>) {
    super(message);
  }
}

/**
 * The only way the app calls the API. Attaches the current access token (supabase-js refreshes it
 * if needed); a 401 means the session is dead server-side → sign out (router redirects).
 */
export async function api<S extends z.ZodType>(path: string, schema: S, init?: RequestInit): Promise<z.infer<S>> {
  const { data, error } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    // Refresh failed for a transient reason (offline): keep the user, let the query retry.
    if (error && isAuthRetryableFetchError(error)) throw new ApiError(0, 'Offline');
    await signOut();
    throw new ApiError(401, 'Not signed in');
  }
  const res = await fetch(`${env.apiBaseUrl}${path}`, {
    ...init,
    headers: {
      ...init?.headers,
      ...(init?.body ? { 'Content-Type': 'application/json' } : null),
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  }).catch(() => {
    throw new ApiError(0, "Can't reach Swole right now. Check your connection.");
  });
  if (res.status === 401) {
    // The server has no account rows for this sign-in: deleted (from another device, or this one), or
    // briefly missing (a database cutover). Its data leaves this phone; signing in again opens it anew
    // from the server (data/forget.ts).
    const gone = apiErrorSchema.safeParse(await res.json().catch(() => null)).data?.code === ACCOUNT_DELETED;
    const user = useSession.getState().user?.id;
    if (gone && user) forgetAccount(user);
    await signOut();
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
}

/** JSON body helper: `api(path, schema, json('PATCH', body))`. */
export const json = (method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});

/** Runs one command (ADR 0026) as the app: `command('undo_change', { changeId, idempotencyKey })`. */
export const command = <N extends CommandName>(name: N, input: CommandInput<N>): Promise<CommandOutput<N>> =>
  api(commandPath(name), commandOutputSchema(name), json('POST', input)) as Promise<CommandOutput<N>>;
