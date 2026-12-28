import type { SupabaseClient } from '@supabase/supabase-js';
import { RENEWAL, urlOf } from './verdict';

type OnReconnect = (fn: () => void) => () => void;

/**
 * Renewing the sign-in after a time without network (ADR 0072). For 60 seconds after a renewal that failed,
 * supabase-js answers every ask for the session with that failure and asks the server nothing: right for a server
 * that is down, wrong once the phone is on another connection. Whatever waited for the network, the unsent changes
 * first, would go on failing for a minute with the network back.
 *
 * So a new connection (lib/connection.ts) ends both: a renewal still out on the old one (`renewalFetch`), and what
 * is remembered of one that failed (`renewOnReconnect`). One that waits between two of its tries goes on by itself,
 * within 13 seconds.
 *
 * `renewalFetch` goes around `verdictFetch`, which reads the answer's words: on a connection that went quiet those can fail to come too.
 */
export const renewalFetch =
  (send: typeof fetch, onReconnect: OnReconnect): typeof fetch =>
  (input, init) => {
    if (!RENEWAL.test(urlOf(input))) return send(input, init);
    return new Promise((resolve, reject) => {
      const controller = new AbortController();
      // Ended here whether or not the client heeds the signal. supabase-js takes it for no network, and tries again.
      const stop = onReconnect(() => {
        stop();
        reject(new TypeError('The connection it was on is gone'));
        controller.abort();
      });
      send(input, { ...init, signal: controller.signal }).finally(stop).then(resolve, reject);
    });
  };

/** To be heard before whatever syncs on a new connection: set up with the client itself (auth/supabase.ts). */
export function renewOnReconnect(auth: SupabaseClient['auth'], onReconnect: OnReconnect): () => void {
  // supabase-js has no call for this. In brackets TypeScript still holds the names to the library's own.
  const forget = () => void (auth['lastRefreshFailure'] = null);
  return onReconnect(() => {
    forget();
    // One under way may have used up its tries on the old connection: its failure is not to be remembered either.
    void auth['refreshingDeferred']?.promise.then(forget, forget);
  });
}
