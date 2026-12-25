import type { Session } from '@supabase/supabase-js';
import { commandOutputSchema, commandPath, type CommandInput, type CommandName, type CommandOutput } from '@swole/shared';
import { signOut, useSession } from '../auth/session';
import { forgetAccount } from '../data/forget';
import { supabase } from '../auth/supabase';
import { SecureStoreUnreadable } from '../auth/sessionStore';
import { endsSession } from '../auth/verdict';
import { env } from '../lib/env';
import { createApi, type CallSession } from './request';

const callSession = ({ data, error }: { data: { session: Session | null }; error: unknown }): CallSession => {
  const s = data.session;
  if (s?.access_token) return { token: s.access_token, userId: s.user.id };
  return error && !endsSession(error) ? 'offline' : 'signed-out';
};

/** The phone's secure store can't be read now (auth/sessionStore.ts): like being offline, nothing is known to be wrong. */
const unreadable = (e: unknown): CallSession => {
  if (e instanceof SecureStoreUnreadable) return 'offline';
  throw e;
};
/** Longer than supabase-js goes on trying: a renewal that never ends (it can, when the secure store fails in the middle) is no answer either. */
const NO_ANSWER_MS = 45_000;
const within = (p: Promise<CallSession>): Promise<CallSession> => {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<CallSession>((r) => (timer = setTimeout(r, NO_ANSWER_MS, 'offline')))]).finally(() => clearTimeout(timer));
};
const storedSession = () => within(supabase.auth.getSession().then(callSession, unreadable));

const RENEW_AGAIN_MS = 60_000;
let renewedAt = 0;

/**
 * The only way the app calls the API (api/request.ts). Attaches the current access token (supabase-js
 * refreshes it if needed) and reads whose it is with it; a 401 asks the sign-in server for a new one.
 */
export const api = createApi({
  baseUrl: env.apiBaseUrl,
  session: storedSession,
  renew: async () => {
    // An API that refuses a token this new won't take the next one either.
    if (Math.abs(Date.now() - renewedAt) < RENEW_AGAIN_MS) return storedSession();
    const next = await within(supabase.auth.refreshSession().then(callSession, unreadable));
    if (typeof next === 'object') renewedAt = Date.now();
    return next;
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
