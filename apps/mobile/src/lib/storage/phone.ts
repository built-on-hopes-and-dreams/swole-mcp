/** The phone's side of Supabase Storage for files that are sent in pieces or read with the user's own session. */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { supabase } from '../../auth/supabase';
import { NO_ANSWER_MS } from '../../auth/verdict';
import { onReconnect } from '../connection';
import { env } from '../env';
import { endingHttp } from './calls';

export const STORAGE_URL = `${env.supabaseUrl}/storage/v1`;

export const storageHttp = endingHttp({ fetch: (url, { body, ...init }) => fetch(url, { ...init, body: body as BodyInit | undefined }), onReconnect });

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

/**
 * The signed-in user's access token, or null when signed out or when it couldn't be had in time: it may be renewed
 * first, on a connection that goes quiet, and an upload queue must not wait on that for ever.
 */
export async function storageToken(): Promise<string | null> {
  let late: ReturnType<typeof setTimeout>;
  const none = new Promise<null>((r) => (late = setTimeout(r, NO_ANSWER_MS, null)));
  return Promise.race([supabase.auth.getSession().then(({ data }) => data.session?.access_token ?? null), none]).finally(() => clearTimeout(late));
}
