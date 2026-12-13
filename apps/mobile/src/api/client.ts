import type { z } from 'zod';
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { apiErrorSchema } from '@swole/shared';
import { signOut } from '../auth/session';
import { supabase } from '../auth/supabase';
import { env } from '../lib/env';

export class ApiError extends Error {
  /** status 0 = never reached the server (offline). `code` is the API's machine-readable reason. */
  constructor(public status: number, message: string, public code?: string) {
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
    await signOut();
    throw new ApiError(401, 'Session expired');
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = apiErrorSchema.safeParse(body).data;
    throw new ApiError(res.status, err?.message ?? res.statusText, err?.code);
  }
  return schema.parse(body);
}

/** JSON body helper: `api(path, schema, json('PATCH', body))`. */
export const json = (method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});
