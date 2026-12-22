/**
 * The one owner of each user's data on the phone (ADR 0058): their database file, the engine over it
 * and the query cache's file, outside React. Screens and the background task never open files: they
 * take a lease, and the host opens the user's files for the first lease, shares them with every lease
 * after, and closes them once no lease is left, or at once when the user signs out or another signs in.
 *
 * A user's data is in one state at a time:
 *
 *     closed ──acquire──▶ opening ──open done──▶ open ──last lease ends (+1 turn)──▶ closing ──▶ closed
 *       ▲                    │                     └──end (sign-out, switch, deletion)──▶ closing
 *       │                    │                                    account deleted: closing ──▶ deleting ──▶ closed
 *       └──next acquire── failed ◀──open failed (what it opened closed; its leases get the error)
 *                         stuck ◀──a file didn't close (on open or close): nothing opens again until the app restarts
 *
 * - One opening per user: leases taken while it opens (the screens and a background run starting
 *   together) wait for the same promise, so there is never a second connection to one file.
 * - The last lease's end closes the files a turn later, so a remount in the same commit (React
 *   StrictMode, a navigator replacing the screen) keeps them; any later lease finds them closed and
 *   opens them anew.
 * - `end` ends the engine's server calls and halts every lease holder at once (the screens stop syncing,
 *   a background run waiting on the server lets go at once and stops at its next step), waits for each
 *   lease to end, then closes: the engine and its timers stop before the file closes. Leases taken
 *   meanwhile wait for the close and get a fresh open.
 * - Files closed are never handed out again: a lease only ever gets the files of the open it waited for.
 * - A deleted account (marked for good, data/forget.ts) is never opened again: its leases are refused,
 *   those that waited on its close too. Its files are deleted in the `deleting` state, after the close
 *   and before the data counts as closed; or at the next launch.
 * - Closed means every connection closed: when a file doesn't close, the user's data stays `stuck`
 *   (its leases get the error) rather than open a second connection to the file. A JS reload or a
 *   restart closes every connection (the native module's onDestroy).
 */
import { FilesLeftOpenError, type UserFiles } from './userFiles';

/** A lease of an account deleted on this phone: its data is never opened again. */
export class AccountDeletedError extends Error {
  constructor() {
    super('This account was deleted on this phone');
    this.name = 'AccountDeletedError';
  }
}

export interface LeaseHolder {
  /** Who holds it, for the warning when an end waits on it. */
  name: string;
  /** Asked to stop using the data when the user's data must close (sign-out, another user, deletion). */
  halt?: () => void | Promise<void>;
}

export interface UserDataLease {
  readonly userId: string;
  /** The user's files once open; rejects with the open's error. */
  readonly ready: Promise<UserFiles>;
  /** The files now, if this lease has them (a remount draws at once). */
  current(): UserFiles | null;
  /** Ends the lease (more calls do nothing). The files close a turn after the last lease ends. */
  release(): void;
}

export type UserDataState = 'closed' | 'opening' | 'open' | 'closing' | 'deleting' | 'failed' | 'stuck';

export interface UserDataHost {
  acquire(userId: string, holder: LeaseHolder): UserDataLease;
  /**
   * Closes the user's data now: ends its server calls and halts the lease holders, waits for their
   * leases, closes (and deletes a deleted account's files). Resolves once closed; rejects with what
   * failed (the data is closed all the same, unless it is `stuck`).
   */
  end(userId: string): Promise<void>;
  /** Deletes the files left of every account deleted on this phone (closed ones; an open one's go with its close). */
  deleteForgotten(): Promise<void>;
  state(userId: string): UserDataState;
  /** Users whose data is not closed (stuck included). */
  users(): ReadonlySet<string>;
}

interface Lease {
  holder: LeaseHolder;
  ended: boolean;
  session: Session | null;
  ready: Deferred<UserFiles>;
  endedAt: Deferred<void>;
}

interface Session {
  userId: string;
  state: 'opening' | 'open' | 'closing' | 'deleting' | 'stuck';
  files: UserFiles | null;
  leases: Set<Lease>;
  closeQueued: boolean;
  ending: Promise<void> | null;
  /** The close, once it started. */
  closing: Promise<void> | null;
  /** Settles once the open has finished, either way. */
  settled: Deferred<void>;
  /** Resolves once the session is over: closed (its files deleted if the account was), its open failed, or stuck. */
  over: Deferred<void>;
  /** Why the session is stuck. */
  error: unknown;
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (v: T) => void;
  reject: (e: unknown) => void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  // Nobody may be waiting on a lease's ready (a lease ended before its open failed): no unhandled rejection for that.
  promise.catch(() => {});
  return { promise, resolve, reject };
}

export function createUserDataHost(deps: {
  /** Opens the user's files (data/userFiles.ts behind the device catalogue); closes what it opened when it fails. */
  open: (userId: string) => Promise<UserFiles>;
  /** Accounts deleted on this phone (data/forget.ts): never opened again, their files deleted. */
  forgotten: { list: () => readonly string[] };
  /** Deletes a closed user's files (both, those still there); rejects if one can't go. */
  deleteFiles: (userId: string) => Promise<void>;
  /** Runs `fn` on a later turn (the deferred close). */
  defer?: (fn: () => void) => void;
  /** How long an end waits on a lease before saying which holder keeps it (it keeps waiting). */
  slowEndMs?: number;
  warn?: (message: string, e?: unknown) => void;
}): UserDataHost {
  const defer = deps.defer ?? ((fn: () => void) => void setTimeout(fn, 0));
  const warn = deps.warn ?? ((m: string, e?: unknown) => console.warn(`[user data] ${m}`, ...(e === undefined ? [] : [e])));
  const slowEndMs = deps.slowEndMs ?? 10_000;
  const sessions = new Map<string, Session>();
  /** Users whose last open failed, with its error, until the next acquire tries again from scratch. */
  const failed = new Map<string, unknown>();

  const isForgotten = (userId: string) => deps.forgotten.list().includes(userId);

  /** Deletes a deleted account's closed files; when one can't go, the next launch tries again (root layout). */
  const deleteFiles = async (userId: string) => {
    try {
      await deps.deleteFiles(userId);
    } catch (e) {
      warn("couldn't delete a deleted account's data yet", e);
    }
  };

  /** A file didn't close: the session stays, so nothing opens the file again; its leases get the error. */
  const stick = (s: Session, e: FilesLeftOpenError) => {
    s.state = 'stuck';
    s.error = e;
    s.files = null;
    for (const l of s.leases) {
      l.session = null;
      l.ready.reject(e);
    }
    s.leases.clear();
    s.over.resolve();
  };

  /**
   * Closes the files (engine first, data/userFiles.ts), then deletes them if the account was deleted;
   * only then is the session over. Rejects with what failed: the engine's stop (the files closed all
   * the same) or a file that didn't close (stuck).
   */
  const close = (s: Session): Promise<void> =>
    (s.closing ??= (async () => {
      s.state = 'closing';
      const files = s.files!;
      s.files = null;
      let stopFailed: { error: unknown } | null = null;
      try {
        await files.close();
      } catch (error) {
        if (error instanceof FilesLeftOpenError) {
          stick(s, error);
          throw error;
        }
        stopFailed = { error };
      }
      if (isForgotten(s.userId)) {
        s.state = 'deleting';
        await deleteFiles(s.userId);
      }
      sessions.delete(s.userId);
      s.over.resolve();
      if (stopFailed) throw stopFailed.error;
    })());

  const queueClose = (s: Session) => {
    if (s.closeQueued) return;
    s.closeQueued = true;
    defer(() => {
      s.closeQueued = false;
      if (s.state !== 'open' || s.leases.size > 0 || s.ending) return;
      close(s).catch((e: unknown) => warn("closing a user's data failed", e));
    });
  };

  const start = (userId: string): Session => {
    const s: Session = {
      userId,
      state: 'opening',
      files: null,
      leases: new Set(),
      closeQueued: false,
      ending: null,
      closing: null,
      settled: deferred(),
      over: deferred(),
      error: null,
    };
    sessions.set(userId, s);
    // A turn later, so the caller's lease is in the session before the open can finish or fail.
    Promise.resolve()
      .then(() => deps.open(userId))
      .then(
        (files) => {
          s.files = files;
          s.state = 'open';
          for (const l of s.leases) l.ready.resolve(files);
          s.settled.resolve();
          if (s.leases.size === 0 && !s.ending) queueClose(s);
        },
        (e: unknown) => {
          if (e instanceof FilesLeftOpenError) {
            stick(s, e);
            s.settled.resolve();
            return;
          }
          // The opener closed what it had opened: nothing is open, and the next lease opens from scratch.
          sessions.delete(userId);
          failed.set(userId, e);
          for (const l of s.leases) {
            l.session = null;
            l.ready.reject(e);
          }
          s.leases.clear();
          s.settled.resolve();
          s.over.resolve();
        },
      );
    return s;
  };

  const join = (lease: Lease, userId: string) => {
    if (lease.ended) return;
    if (isForgotten(userId)) {
      lease.ready.reject(new AccountDeletedError());
      return;
    }
    const s = sessions.get(userId);
    if (s?.state === 'stuck') {
      lease.ready.reject(s.error);
      return;
    }
    if (s && (s.ending || s.closing)) {
      // Closing (a sign-out, a switch, the last lease's end) or deleting: this lease gets the next open, if any.
      void s.over.promise.then(() => join(lease, userId));
      return;
    }
    failed.delete(userId);
    const session = s ?? start(userId);
    lease.session = session;
    session.leases.add(lease);
    if (session.state === 'open') lease.ready.resolve(session.files!);
  };

  const endLease = (lease: Lease) => {
    if (lease.ended) return;
    lease.ended = true;
    const s = lease.session;
    lease.session = null;
    lease.endedAt.resolve();
    if (!s || !s.leases.delete(lease)) return;
    if (s.leases.size === 0 && s.state === 'open' && !s.ending) queueClose(s);
  };

  const end = (s: Session): Promise<void> =>
    (s.ending ??= (async () => {
      await s.settled.promise;
      if (s.state === 'stuck') throw s.error;
      // Closing already (the last lease ended a turn ago): done once that close is.
      if (s.closing) return s.closing;
      if (s.state !== 'open') return; // the open failed: nothing is open
      // With the halts, not after the leases: a holder waiting on the server (a background run's sync)
      // lets go now, not whenever the server answers.
      s.files!.engine.endServerCalls();
      const leases = [...s.leases];
      await Promise.all(
        leases.map(async (l) => {
          try {
            await l.holder.halt?.();
          } catch (e) {
            warn(`${l.holder.name} failed to stop`, e);
          }
        }),
      );
      const slow = setTimeout(() => {
        const left = [...s.leases].map((l) => l.holder.name);
        if (left.length) warn(`closing waits on ${left.join(', ')}, which still hold the data`);
      }, slowEndMs);
      try {
        await Promise.all(leases.map((l) => l.endedAt.promise));
      } finally {
        clearTimeout(slow);
      }
      await close(s);
    })());

  return {
    acquire(userId, holder) {
      const lease: Lease = { holder, ended: false, session: null, ready: deferred(), endedAt: deferred() };
      join(lease, userId);
      return {
        userId,
        ready: lease.ready.promise,
        current: () => (lease.session?.state === 'open' ? lease.session.files : null),
        release: () => endLease(lease),
      };
    },
    async end(userId) {
      const s = sessions.get(userId);
      if (!s) return;
      await end(s);
    },
    async deleteForgotten() {
      // An account with a session is deleted by its close (or stays, stuck); leases of all of them are refused.
      for (const id of deps.forgotten.list()) if (!sessions.has(id)) await deleteFiles(id);
    },
    state: (userId) => sessions.get(userId)?.state ?? (failed.has(userId) ? 'failed' : 'closed'),
    users: () => new Set(sessions.keys()),
  };
}

/**
 * The auth side of the host: when the signed-in user changes (sign-out, or another account signs in),
 * the one before's data closes at once (its screens and background run halted first). Returns stop.
 */
export function endWhenSignedOut(
  session: { subscribe: (fn: (s: { user: { id: string } | null }, prev: { user: { id: string } | null }) => void) => () => void },
  host: Pick<UserDataHost, 'end'>,
  warn: (message: string, e: unknown) => void = (m, e) => console.warn(`[user data] ${m}`, e),
): () => void {
  return session.subscribe((s, prev) => {
    const was = prev.user?.id;
    if (was && was !== s.user?.id) host.end(was).catch((e: unknown) => warn("closing the signed-out user's data failed", e));
  });
}
