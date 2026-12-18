import { useEffect, useState } from 'react';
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
export function useNow(step: number, anchor: number | null = 0): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (anchor === null) return;
    let id: ReturnType<typeof setTimeout> | null = null;
    const tick = () => {
      const at = Date.now();
      setNow(at);
      id = setTimeout(tick, nextTick(at, step, anchor) - at);
    };
    const stop = () => {
      if (id) clearTimeout(id);
      id = null;
    };
    tick();
    const sub = AppState.addEventListener('change', (s) => {
      stop();
      if (s === 'active') tick();
    });
    return () => {
      stop();
      sub.remove();
    };
  }, [step, anchor]);
  return now;
}

// Pure formatters live in lib/elapsed.ts (testable without React Native); re-exported here.
export { formatElapsed, formatElapsedMs } from './elapsed';
