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
 * An account the server says is gone (data/forget.ts marks it) is not opened while marked:
 *
 *     marked ──its data closes──▶ files deleted ──the account signs in again here (readmit)──▶ not marked ──acquire──▶ a new, empty mirror
 *                                               └──the next launch (deleteForgotten)──▶ not marked
 *
 *   Each mark has a generation (data/forgottenAccounts.ts), new each time the account is marked. A
 *   sign-in readmits the generation it answered, and a readmission or launch deletion ends only the
 *   generation it began with: a 401 `account_deleted` that comes meanwhile is a new mark, and it stays.
 *   An account's readmissions and launch deletions take turns (one queue per account), so the two never
 *   delete its files at once, nor does one delete the files of a mirror the other let open.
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
 * - A marked account (data/forget.ts: deleted here, or the server answered 401 `account_deleted`) is
 *   never opened while marked: its leases are refused, those that waited on its close too. Its files are
 *   deleted in the `deleting` state, after the close and before the data counts as closed; or at the
 *   next launch. The mark ends only once its files are gone: when the account signs in again on this
 *   phone (`readmit`; its leases wait for that), which a deleted account can't, or at the next launch
 *   (`deleteForgotten`), when no lease from before can come. Its old files are never reopened.
 * - Closed means every connection closed: when a file doesn't close, the user's data stays `stuck`
 *   (its leases get the error) rather than open a second connection to the file. A JS reload or a
 *   restart closes every connection (the native module's onDestroy).
 */
import type { ForgottenAccounts } from './forgottenAccounts';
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
  /**
   * At launch, once a marked account still signed in was signed out (`deleteDeletedAtLaunch`): deletes
   * the files left of every marked account (closed ones; an open one's go with its close), and ends the
   * mark of each whose files are gone, unless it was marked again meanwhile. Each account's turn waits
   * for its readmission, if one is under way. Rejects with what failed after trying them all (those stay
   * marked).
   */
  deleteForgotten(): Promise<void>;
  /**
   * The account signed in on this phone (not a session restored at launch): proof that it exists. If
   * it is marked, its data closes, its old files are deleted, and then the mark this sign-in answered
   * ends, so its next lease opens a new, empty mirror that syncs from the server; its leases wait for
   * this. A mark recorded meanwhile (a 401 `account_deleted` for this sign-in) stays, and its leases are
   * refused. Rejects with what failed (the mark stays; the account's next lease tries again, until the
   * account is marked again).
   */
  readmit(userId: string): Promise<void>;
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
  /** Marked accounts (data/forget.ts): never opened while marked, their files deleted; a mark ends by its generation. */
  forgotten: ForgottenAccounts;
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
  /**
   * Marked accounts that signed in again, with the generation of the mark the sign-in answered: their
   * leases wait for its readmission and then open anew. A newer mark is not readmitted by it.
   */
  const signedInAgain = new Map<string, number>();
  /** A readmission under way or waiting for its turn, per user, with the generation it ends. */
  const readmitting = new Map<string, { generation: number; done: Promise<void> }>();
  /** Per user, the end of the queue its readmissions and launch deletions run through, one at a time. */
  const turns = new Map<string, Promise<void>>();

  const isForgotten = (userId: string) => deps.forgotten.generation(userId) !== null;

  /** Runs `op` once the user's earlier readmissions and launch deletions are over (whether or not they failed). */
  const inTurn = (userId: string, op: () => Promise<void>): Promise<void> => {
    const result = (turns.get(userId) ?? Promise.resolve()).then(op);
    const over = result.then(
      () => {},
      () => {},
    );
    turns.set(userId, over);
    void over.then(() => {
      if (turns.get(userId) === over) turns.delete(userId);
    });
    return result;
  };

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

  /**
   * Ends the account's mark of this generation once its data is over and its files are deleted, in the
   * account's turn. A newer mark stays, and so does this one when a file can't go (or didn't close:
   * stuck): then this rejects, and the next lease tries again while the sign-in's generation is the
   * mark's. Done (without ending anything) when the mark is no longer this generation by its turn.
   */
  const readmitNow = (userId: string, generation: number): Promise<void> => {
    const under = readmitting.get(userId);
    if (under?.generation === generation) return under.done;
    const done = inTurn(userId, async () => {
      // Ended by the launch deletion, or marked again since the sign-in: nothing of this mark to readmit.
      if (deps.forgotten.generation(userId) === generation) {
        const s = sessions.get(userId);
        if (s) {
          // The sign-out before this sign-in ended it already (endWhenSignedOut); else end it now. Its
          // close deletes the files (it is marked); a failed engine stop still closes them.
          await end(s).catch((e: unknown) => {
            if (!(e instanceof FilesLeftOpenError)) warn("closing a deleted account's data failed", e);
          });
          await s.over.promise;
          if (sessions.get(userId) === s) throw s.error; // stuck: a file didn't close
        }
        await deps.deleteFiles(userId);
        // Only the mark this sign-in answered: one recorded meanwhile (a 401 during the readmission) stays.
        deps.forgotten.end(userId, generation);
      }
      if (signedInAgain.get(userId) === generation) signedInAgain.delete(userId);
    }).finally(() => {
      if (readmitting.get(userId)?.done === done) readmitting.delete(userId);
    });
    readmitting.set(userId, { generation, done });
    return done;
  };

  const join = (lease: Lease, userId: string) => {
    if (lease.ended) return;
    const generation = deps.forgotten.generation(userId);
    if (generation !== null) {
      const answered = signedInAgain.get(userId);
      if (answered !== generation) {
        // Not signed in again since this mark: a sign-in that answered an earlier mark doesn't readmit it.
        if (answered !== undefined) signedInAgain.delete(userId);
        lease.ready.reject(new AccountDeletedError());
        return;
      }
      readmitNow(userId, generation).then(
        () => join(lease, userId),
        (e: unknown) => lease.ready.reject(e),
      );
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
      // Each account in its own turn, side by side: one waiting on its readmission holds up no other.
      const results = await Promise.allSettled(
        deps.forgotten.list().map((id) =>
          inTurn(id, async () => {
            const generation = deps.forgotten.generation(id);
            // Readmitted in an earlier turn; or its data is not closed, and its close deletes its files (or it stays, stuck).
            if (generation === null || sessions.has(id)) return;
            await deps.deleteFiles(id);
            deps.forgotten.end(id, generation);
          }),
        ),
      );
      const errors = results.flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : []));
      if (errors.length) throw new AggregateError(errors, "the files of a deleted account couldn't be deleted yet; the next launch tries again");
    },
    readmit(userId) {
      const generation = deps.forgotten.generation(userId);
      if (generation === null) return Promise.resolve();
      signedInAgain.set(userId, generation);
      return readmitNow(userId, generation);
    },
    state: (userId) => sessions.get(userId)?.state ?? (failed.has(userId) ? 'failed' : 'closed'),
    users: () => new Set(sessions.keys()),
  };
}

/**
 * The auth side of the host. When the signed-in user changes (sign-out, or another account signs in),
 * the one before's data closes at once (its screens and background run halted first). When an account
 * signs in (the user becomes it; a session restored at launch is not a change), it is readmitted: a
 * marked account's old files go and its mark ends before its data opens. Returns stop.
 */
export function followSignedInUser(
  session: { subscribe: (fn: (s: { user: { id: string } | null }, prev: { user: { id: string } | null }) => void) => () => void },
  host: Pick<UserDataHost, 'end' | 'readmit'>,
  warn: (message: string, e: unknown) => void = (m, e) => console.warn(`[user data] ${m}`, e),
): () => void {
  return session.subscribe((s, prev) => {
    const was = prev.user?.id;
    const now = s.user?.id;
    if (was === now) return;
    if (was) host.end(was).catch((e: unknown) => warn("closing the signed-out user's data failed", e));
    // Synchronously, before the signed-in screens take their lease: they wait for it.
    if (now) host.readmit(now).catch((e: unknown) => warn("deleting the old data of an account that signed in again failed", e));
  });
}

/**
 * At launch: a marked account still signed in (the app ended between the mark and its sign-out, or the
 * session was restored) is signed out first, as the mark asked; then the files left of marked accounts
 * go and their marks end (`deleteForgotten`). Before any lease of a marked account could open it again.
 */
export async function deleteDeletedAtLaunch(o: {
  signedIn: string | null;
  forgotten: { list: () => readonly string[] };
  signOut: () => Promise<void>;
  host: Pick<UserDataHost, 'deleteForgotten'>;
}): Promise<void> {
  if (o.signedIn && o.forgotten.list().includes(o.signedIn)) await o.signOut();
  await o.host.deleteForgotten();
}
