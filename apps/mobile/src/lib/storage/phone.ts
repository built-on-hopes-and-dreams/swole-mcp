/** The phone's side of Supabase Storage for files that are sent in pieces or read with the user's own session. */
import { AppState } from 'react-native';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { supabase } from '../../auth/supabase';
import { EngineStoppedError } from '../../data/engine';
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

/** The signed-in user's access token, or null when signed out. */
export async function storageToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

/** Waits between upload retries after a failure, seconds: the last repeats. */
const RETRY_WAITS_S = [5, 30, 120, 600] as const;

/** Runs an upload queue now, on each return to the app, on each new connection, and after failures (growing waits). */
export function keepSending(run: () => Promise<string>): { go: () => void; stop: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let failures = 0;
  let turn = 0;
  let stopped = false;
  const unplan = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const go = () => {
    if (stopped) return;
    unplan();
    const mine = ++turn;
    void run().then(
      (r) => {
        // Asked again meanwhile, which joined the same run: the last to ask plans what follows.
        if (stopped || mine !== turn) return;
        failures = r === 'waiting' ? failures + 1 : 0;
        if (r === 'waiting') timer = setTimeout(go, RETRY_WAITS_S[Math.min(failures, RETRY_WAITS_S.length) - 1]! * 1000);
      },
      (e: unknown) => {
        // The user's data closed under the run (sign-out, ADR 0058): what is left waits for their next sign-in.
        if (!(e instanceof EngineStoppedError)) throw e;
      },
    );
  };
  go();
  const app = AppState.addEventListener('change', (s) => s === 'active' && go());
  const net = onReconnect(() => {
    failures = 0;
    go();
  });
  return {
    go,
    stop() {
      stopped = true;
      unplan();
      app.remove();
      net();
    },
  };
}
