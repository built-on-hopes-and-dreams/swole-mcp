import type { Session, SupportedStorage } from '@supabase/supabase-js';

/**
 * Where the session is kept (ADR 0072). Its tokens are in the phone's secure store; who they belong to, or that
 * the user signed out, is in plain app storage, so opening the app never waits on, or trusts, the secure store
 * to say whether anyone is signed in.
 *
 * Android's key store can fail for a moment (it is busy, or restarting), and it then answers as if the key were
 * gone; expo-secure-store takes that for a lost key and deletes what it was asked to read. So the tokens are
 * kept twice, under two keys, and when the first comes back empty while someone is signed in the second is not
 * even asked for until the secure store has shown, on a value of no worth, that it works again. Only a working
 * store that can give neither copy means the session is gone; a store that doesn't work is an error, and changes nothing.
 */
export interface SecureSlot {
  get: () => string | null;
  set: (value: string) => void;
  remove: () => Promise<void>;
}
export interface PlainStore {
  getItemSync: (key: string) => string | null;
  setItemSync: (key: string, value: string) => void;
}
export interface SessionUser {
  id: string;
  email: string | null;
}

/** Who is signed in on this phone (JSON), or `OUT` after a sign-out; nothing on a phone no version that writes it has run on. */
export const SIGNED_IN_KEY = 'swole.signed-in';
const OUT = 'out';
/** How long to wait before each new look at a secure store that failed. */
const LOOK_AGAIN_MS = [200, 800, 2000, 4000];

/** The secure store doesn't work now: says nothing about the session. */
export class SecureStoreUnreadable extends Error {
  constructor(cause: unknown) {
    super("the phone's secure store can't be read now", { cause });
    this.name = 'SecureStoreUnreadable';
  }
}

export const toUser = (s: Pick<Session, 'user'> | null | undefined): SessionUser | null => (s?.user?.id ? { id: s.user.id, email: s.user.email ?? null } : null);

const parsed = (raw: string | null): Session | null => {
  try {
    const s = raw ? (JSON.parse(raw) as Session) : null;
    return s?.user?.id ? s : null;
  } catch {
    return null;
  }
};

export function createSessionStore(o: {
  key: string;
  /** The tokens' two places, each under a key of its own in the key store. */
  slots: readonly [SecureSlot, SecureSlot];
  /** A third, for finding out whether the secure store works. */
  probe: SecureSlot;
  /** A place for anything else supabase-js keeps (a sign-in under way). */
  other: (key: string) => SecureSlot;
  plain: PlainStore;
  sleep?: (ms: number) => Promise<void>;
  warn?: (message: string, e?: unknown) => void;
}): SupportedStorage & { signedIn: () => SessionUser | null } {
  const sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const warn = o.warn ?? ((m, e) => console.warn(`[sign-in] ${m}`, ...(e === undefined ? [] : [e])));

  /** What plain storage would not take, for as long as the app runs. */
  let unsaved: string | null = null;
  const setMark = (raw: string) => {
    try {
      o.plain.setItemSync(SIGNED_IN_KEY, raw);
      unsaved = null;
    } catch (e) {
      unsaved = raw;
      warn("who is signed in couldn't be written", e);
    }
  };
  /** The user, `OUT`, or null when plain storage says nothing (or can't be read). */
  const mark = (): SessionUser | typeof OUT | null => {
    try {
      const raw = unsaved ?? o.plain.getItemSync(SIGNED_IN_KEY);
      return raw === null || raw === OUT ? raw : (JSON.parse(raw) as SessionUser);
    } catch (e) {
      warn("who is signed in couldn't be read", e);
      return null;
    }
  };
  /** Whether the session is the marked user's. */
  const mine = (s: Session | null, m = mark()): s is Session => s !== null && m !== OUT && (m === null || m.id === s.user.id);

  const write = (value: string) => {
    let why: unknown;
    const failed = o.slots.filter((slot) => {
      try {
        slot.set(value);
        return false;
      } catch (e) {
        why = e;
        warn("the secure store couldn't be written", e);
        return true;
      }
    });
    // Neither place took it: what they hold stays, since the sign-in server still takes the token before the last.
    if (failed.length === o.slots.length) throw why;
    // One did: an older session must not stay where this one belongs.
    for (const slot of failed) slot.remove().catch((e: unknown) => warn("an old copy couldn't be removed", e));
    const user = toUser(parsed(value));
    if (user) setMark(JSON.stringify(user));
  };

  /** `write`, for a session that is there already: not being able to put it back loses nothing. */
  const putBack = (value: string) => {
    try {
      write(value);
    } catch {
      // Said by write; the next read tries again.
    }
  };

  const works = (): boolean => {
    const value = `${Math.random()}`;
    o.probe.set(value);
    return o.probe.get() === value;
  };

  /** The session wasn't where it should be while someone is signed in. */
  const lookAgain = async (): Promise<string | null> => {
    let why: unknown = new Error('it lost what was just written');
    for (const [i, ms] of LOOK_AGAIN_MS.entries()) {
      await sleep(ms);
      if (mark() === OUT) return null; // signed out meanwhile
      try {
        if (!works()) continue;
        let unread: unknown;
        const read = o.slots.map((s) => {
          try {
            return s.get();
          } catch (e) {
            unread = e;
            return null;
          }
        });
        // A copy that can't be read while the store works may yet be; after the last look it is as good as gone.
        if (unread !== undefined && i < LOOK_AGAIN_MS.length - 1) continue;
        const found = read.filter((raw) => mine(parsed(raw)));
        // The one renewed last: a copy that missed a write must not come back over a newer one.
        const newest = found.sort((a, b) => (parsed(b)!.expires_at ?? 0) - (parsed(a)!.expires_at ?? 0))[0];
        if (!newest) {
          warn('the session is gone from the secure store');
          return null;
        }
        warn('the secure store had lost the session; its other copy is back in place');
        putBack(newest);
        return newest;
      } catch (e) {
        why = e;
      }
    }
    throw new SecureStoreUnreadable(why);
  };
  let looking: Promise<string | null> | null = null;

  return {
    signedIn() {
      const m = mark();
      if (m === OUT) return null;
      if (m) return m;
      // Signed in by a version of the app that kept the tokens alone, or not at all.
      try {
        const raw = o.slots[0].get();
        const user = toUser(parsed(raw));
        if (raw && user) putBack(raw);
        return user;
      } catch (e) {
        warn("the secure store couldn't be read", e);
        return null;
      }
    },
    getItem(key) {
      if (key !== o.key) return o.other(key).get();
      const m = mark();
      if (m === OUT) return null;
      try {
        const raw = o.slots[0].get();
        if (m === null || mine(parsed(raw), m)) return raw;
      } catch (e) {
        warn("the secure store couldn't be read", e);
      }
      return (looking ??= lookAgain().finally(() => (looking = null)));
    },
    setItem(key, value) {
      if (key === o.key) write(value);
      else o.other(key).set(value);
    },
    async removeItem(key) {
      if (key !== o.key) return o.other(key).remove();
      // Said first, so that from here on nobody is signed in, whatever becomes of the tokens.
      setMark(OUT);
      const left = (await Promise.allSettled(o.slots.map((s) => s.remove()))).filter((r) => r.status === 'rejected');
      for (const r of left) warn("a copy of the session couldn't be removed", r.reason);
      if (unsaved !== null && left.length) throw left[0]!.reason;
    },
  };
}
