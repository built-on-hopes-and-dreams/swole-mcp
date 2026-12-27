/** The phone's side of Supabase Storage for files that are sent in pieces or read with the user's own session. */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { supabase } from '../../auth/supabase';
import { env } from '../env';
import type { Http } from './tus';

export const STORAGE_URL = `${env.supabaseUrl}/storage/v1`;

export const storageHttp: Http = async (method, url, headers, body) => {
  const res = await fetch(url, { method, headers, body: body as BodyInit | undefined });
  return { status: res.status, header: (n) => res.headers.get(n), text: () => res.text() };
};

/**
 * The session files in a private bucket are read with, for screens: the latest one, kept by the renewals
 * auth itself makes, and gone at a sign-out. Null until it is known.
 */
const session = createStore<{ token: string | null }>(() => ({ token: null }));
supabase.auth.onAuthStateChange((event, s) => {
  // Null at the start only says that it couldn't be renewed yet, offline.
  if (s || event === 'SIGNED_OUT') session.setState({ token: s?.access_token ?? null });
});
export const useStorageToken = () => useStore(session, (s) => s.token);

/** The signed-in user's access token, or null when signed out. */
export async function storageToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

/** Waits between upload retries after a failure, seconds: the last repeats. */
export const RETRY_WAITS_S = [5, 30, 120, 600] as const;
