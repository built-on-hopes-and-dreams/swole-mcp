/** The phone's side of Supabase Storage for files that are sent in pieces or read with the user's own session. */
import { supabase } from '../../auth/supabase';
import { env } from '../env';
import type { Http } from './tus';

export const STORAGE_URL = `${env.supabaseUrl}/storage/v1`;

export const storageHttp: Http = async (method, url, headers, body) => {
  const res = await fetch(url, { method, headers, body: body as BodyInit | undefined });
  return { status: res.status, header: (n) => res.headers.get(n), text: () => res.text() };
};

/** The signed-in user's access token, or null when signed out. */
export async function storageToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

/** Waits between upload retries after a failure, seconds: the last repeats. */
export const RETRY_WAITS_S = [5, 30, 120, 600] as const;
