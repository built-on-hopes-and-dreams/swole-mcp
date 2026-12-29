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
  send: (deviceId: string, token: string | null) => Promise<void>;
  /** Calls `fn` each time the connection is a new one; returns stop. */
  onReconnect: (fn: () => void) => () => void;
  log: (e: unknown) => void;
}

export function createPushRegistration(d: PushDeps) {
  let phone: PushPhone | null = null;
  let sent = false;
  let under: Promise<void> | null = null;

  /** Sends the token once. No network, or no answer from Expo's push service: tried again on the next connection, and when the app opens. */
  const send = (): Promise<void> => {
    const to = phone;
    if (!to || sent) return Promise.resolve();
    return (under ??= (async () => {
      try {
        const token = await d.token();
        if (!token) return;
        // The server takes a token only for a phone it knows, and on a new sign-in the first sync tells it.
        await to.sync();
        if (phone !== to) return;
        await d.send(to.deviceId, token);
        sent = phone === to;
      } catch (e) {
        d.log(e);
      }
    })().finally(() => {
      under = null;
    }));
  };

  return {
    /** Another user's data opened, or the same again. Returns stop. */
    start(p: PushPhone): () => void {
      phone = p;
      sent = false;
      const stop = d.onReconnect(() => void send());
      // One still under way for the user before ends first.
      void (under ?? Promise.resolve()).then(send);
      return () => {
        stop();
        if (phone === p) phone = null;
      };
    },
    /** Notifications were just allowed. */
    send,
    /** Before a sign-out, while the session works: the next person on this phone must not get this user's pushes. */
    async forget(): Promise<void> {
      const from = phone;
      phone = null;
      if (!from) return;
      // One on its way would come after, and undo it.
      await under;
      await d.send(from.deviceId, null);
    },
  };
}
