import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { commandOutputSchema, commandPath, type CommandInput, type CommandName, type CommandOutput } from '@swole/shared';
import { signOut, useSession } from '../auth/session';
import { forgetAccount } from '../data/forget';
import { supabase } from '../auth/supabase';
import { env } from '../lib/env';
import { createApi, type CallSession } from './request';

/**
 * The only way the app calls the API (api/request.ts). Attaches the current access token (supabase-js
 * refreshes it if needed) and reads whose it is with it; a 401 signs that user out (router redirects).
 */
export const api = createApi({
  baseUrl: env.apiBaseUrl,
  session: async (): Promise<CallSession> => {
    const { data, error } = await supabase.auth.getSession();
    const s = data.session;
    if (s?.access_token) return { token: s.access_token, userId: s.user.id };
    return error && isAuthRetryableFetchError(error) ? 'offline' : 'signed-out';
  },
  signedInUser: () => useSession.getState().user?.id ?? null,
  forgetAccount,
  signOut,
  fetch: (url, init) => fetch(url, init),
});

/** JSON body helper: `api(path, schema, json('PATCH', body))`. */
export const json = (method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});

/** Runs one command (ADR 0026) as the app: `command('undo_change', { changeId, idempotencyKey })`. */
export const command = <N extends CommandName>(name: N, input: CommandInput<N>): Promise<CommandOutput<N>> =>
  api(commandPath(name), commandOutputSchema(name), json('POST', input)) as Promise<CommandOutput<N>>;
