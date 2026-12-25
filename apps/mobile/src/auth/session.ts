import { create } from 'zustand';
import { NO_ANSWER_MS } from './verdict';
import { SESSION_STORAGE_KEY, sessionStore, supabase } from './supabase';
import { toUser, type SessionUser } from './sessionStore';

export type { SessionUser };

/**
 * Auth state = a pure function of the locally stored Supabase session, plus server verdicts.
 *
 *   stored session ──sync read──▶ user (instant gate decision, no network)
 *   supabase events (SIGNED_IN/OUT, TOKEN_REFRESHED) ──▶ user
 *   the sign-in server refusing to renew it ──▶ SIGNED_OUT ──▶ user = null
 *
 * Nothing else signs out but the user and a deleted account (ADR 0072): an API 401 asks for a new token
 * (api/request.ts), and no answer is never a refusal (auth/verdict.ts).
 *
 * Screens never navigate on auth changes: the router's guards derive from `user`.
 */
/** Who is signed in, read at once from the phone, so the first frame already knows. */
export const useSession = create<{ user: SessionUser | null }>(() => ({ user: sessionStore.signedIn() }));

const setUser = (user: SessionUser | null) => {
  if (useSession.getState().user?.id !== user?.id) useSession.setState({ user });
};

/** How many sessions have ended since the app started. */
let ended = 0;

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
 * Runs while the session still works, before a sign-out the app starts (the button, or a deleted account):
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
      ended++;
      setUser(null);
      signedOut();
      break;
    // INITIAL_SESSION is ignored on purpose: it reports null when offline (retryable refresh
    // failure) even though the session is kept. A dead session arrives as SIGNED_OUT instead.
  }
});

/** The user's own sign-out, and what follows when their session or account is over. Local data stays in that user's own store. */
export async function signOut() {
  if (!leaving && beforeSignOutTasks.size) {
    leaving = true;
    try {
      await Promise.race([Promise.allSettled([...beforeSignOutTasks].map((fn) => fn())), new Promise((r) => setTimeout(r, BEFORE_SIGN_OUT_MS))]);
    } finally {
      leaving = false;
    }
  }
  const before = ended;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // It waits for a renewal under way, and one can stay open for good when the secure store fails in the middle.
    await Promise.race([supabase.auth.signOut({ scope: 'local' }), new Promise((_, no) => (timer = setTimeout(no, NO_ANSWER_MS, new Error('no answer'))))]);
  } catch (e) {
    console.warn('sign-out: the server was not told', e);
  } finally {
    clearTimeout(timer);
  }
  // Ended as asked, and said so above (SIGNED_OUT). Telling the server can take longer than signing in again: the
  // next user is not to be signed out by it.
  if (ended !== before) return;
  try {
    // supabase-js leaves the session where it is when it can't read it, or can't renew it to end it on the
    // server: on this phone it ends all the same.
    await sessionStore.removeItem(SESSION_STORAGE_KEY);
  } finally {
    ended++;
    setUser(null); // even if the network call failed
    signedOut();
  }
}
