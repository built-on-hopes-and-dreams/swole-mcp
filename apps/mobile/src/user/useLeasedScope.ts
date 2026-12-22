/**
 * A signed-in user's scope over a lease from the user data host (ADR 0058), for UserScopeProvider. RN-free,
 * so render tests drive it with the real host over the fake expo-sqlite.
 *
 * Nothing opens during render: the effect takes the lease, and the scope's parts are made over the
 * lease's files once they are open (at once on a remount, when they still are) and disposed before
 * the lease ends. A render React abandons has opened nothing; a StrictMode double effect or a remount
 * in the same commit takes a second lease on the same open files and gives the first back; repeated
 * renders change nothing. When the host must close the files (sign-out, another account) it halts
 * the lease: the parts' services stop at once, and the lease ends when the component unmounts.
 */
import { useEffect, useState } from 'react';
import type { UserDataHost } from '../data/userData';
import type { UserFiles } from '../data/userFiles';

/** What a scope made over a user's open files must do for its lease. */
export interface ScopeParts {
  /** Starts the scope's services (sync, the live channel, …). Returns stop, which the host's halt also calls. */
  start(): () => void;
  /** Takes back what the scope registered on the engine and its timers, and finishes its writes, before the lease ends. */
  dispose(): Promise<void>;
}

export type LeasedScope<P> =
  | { kind: 'opening' }
  | { kind: 'open'; parts: P }
  /** The open failed (the host closed what it had opened); `retry` takes a new lease, which opens from scratch. */
  | { kind: 'failed'; error: unknown; retry: () => void };

export function useLeasedScope<P extends ScopeParts>(host: Pick<UserDataHost, 'acquire'>, userId: string, make: (files: UserFiles) => P): LeasedScope<P> {
  const [attempt, setAttempt] = useState(0);
  const [shown, setShown] = useState<{ kind: 'opening' } | { kind: 'open'; parts: P } | { kind: 'failed'; error: unknown }>({ kind: 'opening' });

  useEffect(() => {
    let mounted = true;
    let parts: P | null = null;
    let stopServices: (() => void) | null = null;
    const halt = () => {
      stopServices?.();
      stopServices = null;
    };
    const lease = host.acquire(userId, { name: 'screens', halt });
    const show = (files: UserFiles) => {
      if (!mounted) return;
      parts = make(files);
      stopServices = parts.start();
      setShown({ kind: 'open', parts });
    };
    const now = lease.current();
    if (now) show(now);
    else {
      setShown((s) => (s.kind === 'opening' ? s : { kind: 'opening' }));
      lease.ready.then(show, (error: unknown) => {
        if (mounted) setShown({ kind: 'failed', error });
      });
    }
    return () => {
      mounted = false;
      halt();
      const made = parts;
      parts = null;
      // The lease ends only once the parts have finished their writes, so the files outlive them.
      if (made)
        void made
          .dispose()
          .catch((e: unknown) => console.warn("[user data] the scope's last writes failed", e))
          .finally(lease.release);
      else lease.release();
    };
  }, [host, userId, make, attempt]);

  return shown.kind === 'failed' ? { kind: 'failed', error: shown.error, retry: () => setAttempt((a) => a + 1) } : shown;
}
