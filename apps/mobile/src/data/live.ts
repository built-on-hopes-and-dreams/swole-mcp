import { LIVE_EVENTS, liveTopic, type LiveEvent, type LivePayload } from '@swole/shared';

/**
 * Live signals (ADR 0030): one private channel per signed-in user, open only while the app is in
 * front. The server sends a hint on it the moment the user's data changes (an agent over MCP,
 * another phone); features subscribe to the event they care about and fetch through their usual
 * path. A missed hint costs nothing: `onCatchUp` fires whenever hints may have been missed (the
 * app came to the front, the channel joined or joined again), and every feature that relies on
 * hints fetches then too.
 *
 * RN-free: the channel (`LiveTransport`) and the app state come in, so tests drive both.
 */

export type LiveStatus = 'joined' | 'failed' | 'closed';

/** Opens one channel on a topic and reports its messages and status. Returns close. */
export interface LiveTransport {
  open(
    topic: string,
    events: readonly string[],
    on: { message: (event: string, payload: unknown) => void; status: (status: LiveStatus) => void },
  ): () => void;
}

/** Whether the app is in front, and changes to it. */
export interface Foreground {
  active(): boolean;
  subscribe(fn: (active: boolean) => void): () => void;
}

export interface Live {
  on<E extends LiveEvent>(event: E, fn: (payload: LivePayload<E>) => void): () => void;
  /** Hints may have been missed: fetch what you rely on. */
  onCatchUp(fn: () => void): () => void;
  /** Follow the app state: open in front, close behind. Returns stop. Mounted by UserScope. */
  start(): () => void;
}

export function createLive(userId: string, deps: { transport: LiveTransport; foreground: Foreground }): Live {
  const listeners = new Map<LiveEvent, Set<(payload: never) => void>>();
  const catchUps = new Set<() => void>();
  let close: (() => void) | null = null;

  const catchUp = () => catchUps.forEach((fn) => fn());
  const message = (event: string, payload: unknown) => {
    if (!Object.hasOwn(LIVE_EVENTS, event)) return;
    const parsed = LIVE_EVENTS[event as LiveEvent].safeParse(payload);
    if (!parsed.success) return;
    listeners.get(event as LiveEvent)?.forEach((fn) => (fn as (p: unknown) => void)(parsed.data));
  };
  const open = () => {
    if (close) return;
    close = deps.transport.open(liveTopic(userId), Object.keys(LIVE_EVENTS), {
      message,
      // Every join, the first and each one after a dropped connection, may follow missed hints.
      status: (s) => s === 'joined' && close && catchUp(),
    });
  };
  const shut = () => {
    const c = close;
    close = null;
    c?.();
  };

  return {
    on: (event, fn) => {
      const set = listeners.get(event) ?? new Set();
      listeners.set(event, set);
      set.add(fn as (payload: never) => void);
      return () => set.delete(fn as (payload: never) => void);
    },
    onCatchUp: (fn) => {
      catchUps.add(fn);
      return () => catchUps.delete(fn);
    },
    start: () => {
      const unsub = deps.foreground.subscribe((active) => {
        if (active) {
          open();
          // Fetch at once rather than wait for the join; the join catches up the gap again.
          catchUp();
        } else shut();
      });
      if (deps.foreground.active()) open();
      return () => {
        unsub();
        shut();
      };
    },
  };
}
