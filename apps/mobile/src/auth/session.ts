import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';
import type { Session } from '@supabase/supabase-js';
import { SESSION_STORAGE_KEY, supabase } from './supabase';

/**
 * Auth state = a pure function of the locally stored Supabase session, plus server verdicts.
 *
 *   stored session ──sync read──▶ user (instant gate decision, no network)
 *   supabase events (SIGNED_IN/OUT, TOKEN_REFRESHED) ──▶ user
 *   an API 401 for the signed-in user's token ──▶ signOut ──▶ SIGNED_OUT ──▶ user = null
 *
 * Screens never navigate on auth changes: the router's guards derive from `user`.
 */
export interface SessionUser {
  id: string;
  email: string | null;
}

const toUser = (s: Pick<Session, 'user'> | null | undefined): SessionUser | null =>
  s?.user?.id ? { id: s.user.id, email: s.user.email ?? null } : null;

/** Synchronous read of the persisted session so the first frame already knows who is signed in. */
function readStoredUser(): SessionUser | null {
  try {
    const raw = SecureStore.getItem(SESSION_STORAGE_KEY);
    return raw ? toUser(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export const useSession = create<{ user: SessionUser | null }>(() => ({ user: readStoredUser() }));

const setUser = (user: SessionUser | null) => {
  if (useSession.getState().user?.id !== user?.id) useSession.setState({ user });
};

const signOutListeners = new Set<() => void>();
/** Runs on every sign-out (the button, or a dead session): drop what belongs to that user on the phone. */
export function onSignOut(fn: () => void): () => void {
  signOutListeners.add(fn);
  return () => void signOutListeners.delete(fn);
}
function signedOut() {
  signOutListeners.forEach((fn) => {
    try {
      fn();
    } catch (e) {
      console.warn('sign-out cleanup failed', e);
    }
  });
}

const beforeSignOutTasks = new Set<() => Promise<unknown>>();
/**
 * Runs while the session still works, before a sign-out the app starts (the button or a 401):
 * tell the server to stop sending this phone that user's pushes. At most a few seconds, so a dead
 * network never holds the sign-out; a 401 inside one doesn't start these again.
 */
export function beforeSignOut(fn: () => Promise<unknown>): () => void {
  beforeSignOutTasks.add(fn);
  return () => void beforeSignOutTasks.delete(fn);
}
let leaving = false;
const BEFORE_SIGN_OUT_MS = 3000;

supabase.auth.onAuthStateChange((event, session) => {
  switch (event) {
    case 'SIGNED_IN':
    case 'TOKEN_REFRESHED':
    case 'USER_UPDATED':
      setUser(toUser(session));
      break;
    case 'SIGNED_OUT':
      setUser(null);
      signedOut();
      break;
    // INITIAL_SESSION is ignored on purpose: it reports null when offline (retryable refresh
    // failure) even though the session is kept. A dead session arrives as SIGNED_OUT instead.
  }
});

/** User-initiated logout, and the reaction to any 401. Local data stays in that user's own store. */
export async function signOut() {
  if (!leaving && beforeSignOutTasks.size) {
    leaving = true;
    try {
      await Promise.race([Promise.allSettled([...beforeSignOutTasks].map((fn) => fn())), new Promise((r) => setTimeout(r, BEFORE_SIGN_OUT_MS))]);
    } finally {
      leaving = false;
    }
  }
  try {
    await supabase.auth.signOut({ scope: 'local' });
  } finally {
    setUser(null); // even if the network call failed
    signedOut();
  }
}
