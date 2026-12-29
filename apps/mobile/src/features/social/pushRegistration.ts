/**
 * Keeps the server's push token for this phone right (ADR 0029), RN-free. One user's at a time: the one whose data is open.
 */
export interface PushPhone {
  /** What the server knows this phone as. */
  deviceId: string;
  /** Resolves when a sync ended, however it went. The first one that reaches the server registers the phone. */
  sync: () => Promise<void>;
}

export interface PushDeps {
  /** This phone's token; null while notifications aren't allowed. */
  token: () => Promise<string | null>;
  /** Tells the server; null forgets it. Rejects when it wasn't taken. */
  send: (deviceId: string, token: string | null, signal: AbortSignal) => Promise<void>;
  /** Calls `fn` whenever the token may go now: a new connection, the app coming to the front, notifications just allowed. Returns stop. */
  onChance: (fn: () => void) => () => void;
  log: (e: unknown) => void;
}

/** The phone's HTTP client and Expo's token service wait for ever on a connection that went quiet. */
export const ANSWER_MS = 45_000;
/** A sign-out waits three seconds at most for what runs before it (auth/session.ts); one request on its way gets the most of them. */
export const SIGN_OUT_MS = 2_000;
/** After a failure, doubling up to the cap. */
export const AGAIN_MS = 30_000;
export const AGAIN_MAX_MS = 15 * 60_000;

/** `run` with an end: rejects, and aborts it, when it has no answer in time. */
async function answered<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const c = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      run(c.signal),
      new Promise<never>((_, no) => {
        timer = setTimeout(() => {
          no(new Error('no answer in time'));
          c.abort();
        }, ANSWER_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** One user's phone, from the data opening until it closes or they sign out. */
function register(d: PushDeps, phone: PushPhone) {
  let over = false;
  let taken = false;
  let trying = false;
  let again = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The request that is out now: what a sign-out has to come after. */
  let out: Promise<void> | null = null;

  const attempt = async (): Promise<void> => {
    const token = await answered(() => d.token());
    if (!token || over) return;
    // The server takes a token only for a phone it knows, and on a new sign-in the first sync tells it.
    await phone.sync();
    if (over) return;
    out = answered((signal) => d.send(phone.deviceId, token, signal));
    await out.finally(() => (out = null));
    taken = true;
  };

  /** Tries now, unless the server has it. Asked while a try is under way (which may be on the connection before): once more if that one fails. */
  const go = async (): Promise<void> => {
    if (over || taken) return;
    if (trying) {
      again = true;
      return;
    }
    clearTimeout(timer);
    trying = true;
    let failed = false;
    try {
      do {
        again = false;
        failed = false;
        try {
          await attempt();
          failures = 0;
        } catch (e) {
          failed = true;
          if (!over) d.log(e);
        }
      } while (again && !taken && !over);
    } finally {
      trying = false;
    }
    if (failed && !over) timer = setTimeout(() => void go(), Math.min(AGAIN_MAX_MS, AGAIN_MS * 2 ** failures++));
  };

  const stopHearing = d.onChance(() => void go());
  void go();

  const stop = () => {
    over = true;
    clearTimeout(timer);
    stopHearing();
  };
  return {
    stop,
    async forget(): Promise<void> {
      stop();
      if (out) {
        // It would come after, and undo this. One that takes longer may be the very call that found the session over.
        let late: ReturnType<typeof setTimeout> | undefined;
        const ended = await Promise.race([out.then(() => true, () => true), new Promise<false>((r) => (late = setTimeout(r, SIGN_OUT_MS, false)))]);
        clearTimeout(late);
        if (!ended) return;
      }
      await answered((signal) => d.send(phone.deviceId, null, signal));
    },
  };
}

export function createPushRegistration(d: PushDeps) {
  let current: ReturnType<typeof register> | null = null;
  return {
    /** A user's data opened. Returns stop. */
    start(phone: PushPhone): () => void {
      current?.stop();
      const mine = (current = register(d, phone));
      return () => {
        mine.stop();
        if (current === mine) current = null;
      };
    },
    /** Before a sign-out, while the session works: the next person on this phone must not get this user's pushes. */
    async forget(): Promise<void> {
      const from = current;
      current = null;
      await from?.forget();
    },
  };
}
