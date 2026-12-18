import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { nextTick } from './elapsed';

/**
 * Current time, re-rendering exactly when a clock on the grid `anchor + k × step` turns over, and
 * only while the app is in the foreground. One render per change of what the clock shows, never a
 * poll in between: a session clock re-renders once a second, a minute label once a minute.
 *
 * `anchor` is where the clock counts from: a stopwatch's or session's start, a countdown's end
 * (its seconds turn over at end − k s), 0 for wall-clock steps. `null` stops it.
 *
 * Timers derive from timestamps (start or end vs now), never from counting ticks, so they stay
 * right after backgrounding or a kill.
 */
export function useNow(step: number, given: number | null = 0): number {
  // A NaN anchor would schedule at 0 ms forever (and never equal itself): such a clock stands still.
  const anchor = given !== null && Number.isFinite(given) ? given : null;
  const [clock, setClock] = useState(() => ({ step, anchor, now: Date.now() }));
  // A new clock reads the time in the same render, so its first frame never shows an old reading
  // (a rest started minutes after mount would otherwise show minutes too many for a frame).
  let current = clock;
  if (clock.step !== step || clock.anchor !== anchor) {
    current = { step, anchor, now: Date.now() };
    setClock(current);
  }
  const started = current.now;
  useEffect(() => {
    if (anchor === null) return;
    let id: ReturnType<typeof setTimeout> | null = null;
    const schedule = (at: number) => {
      id = setTimeout(tick, nextTick(at, step, anchor) - at);
    };
    const tick = () => {
      const at = Date.now();
      setClock({ step, anchor, now: at });
      schedule(at);
    };
    const stop = () => {
      if (id) clearTimeout(id);
      id = null;
    };
    // The render that started this clock read the time: wait for the turn after that reading, at
    // once if it has already passed (a slow commit can take longer than a step).
    id = setTimeout(tick, Math.max(0, nextTick(started, step, anchor) - Date.now()));
    const sub = AppState.addEventListener('change', (s) => {
      stop();
      if (s === 'active') tick();
    });
    return () => {
      stop();
      sub.remove();
    };
  }, [step, anchor]); // eslint-disable-line react-hooks/exhaustive-deps -- `started` belongs to the render that set this clock
  return current.now;
}

/**
 * A value read from the clock that changes far less often than the clock (an "8 min ago" label,
 * today's date in a zone): re-renders only when `read` gives a new value, checked each time the
 * wall clock turns over a `step`. `read` gets the time at the start of the current step, so it
 * returns the same value for the whole step. Every reader of one step shares one timeout, which
 * stops while the app is in the background and checks at once on return.
 */
export function useClockValue<T extends string | number | boolean>(step: number, read: (now: number) => T): T {
  return useSyncExternalStore(tickerFor(step), () => read(Math.floor(Date.now() / step) * step));
}

type Subscribe = (fn: () => void) => () => void;
const tickers = new Map<number, Subscribe>();

function tickerFor(step: number): Subscribe {
  const known = tickers.get(step);
  if (known) return known;
  const listeners = new Set<() => void>();
  let id: ReturnType<typeof setTimeout> | null = null;
  let app: { remove: () => void } | null = null;
  const fire = () => listeners.forEach((f) => f());
  const schedule = () => {
    const at = Date.now();
    id = setTimeout(() => {
      fire();
      schedule();
    }, nextTick(at, step, 0) - at);
  };
  const stop = () => {
    if (id) clearTimeout(id);
    id = null;
  };
  const subscribe: Subscribe = (fn) => {
    listeners.add(fn);
    if (listeners.size === 1) {
      schedule();
      app = AppState.addEventListener('change', (s) => {
        stop();
        if (s === 'active') {
          fire();
          schedule();
        }
      });
    }
    return () => {
      listeners.delete(fn);
      if (listeners.size > 0) return;
      stop();
      app?.remove();
      app = null;
    };
  };
  tickers.set(step, subscribe);
  return subscribe;
}

// Pure formatters live in lib/elapsed.ts (testable without React Native); re-exported here.
export { formatElapsed, formatElapsedMs } from './elapsed';
