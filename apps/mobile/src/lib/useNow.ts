import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/**
 * Current time, re-rendering every `everyMs` while the app is in the foreground. Timers derive
 * from timestamps (start time vs now), never from counting ticks, so they stay right after
 * backgrounding or a kill.
 */
export function useNow(everyMs = 1000, enabled = true): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return;
    let id: ReturnType<typeof setInterval> | null = null;
    const startTicking = () => {
      setNow(Date.now());
      id ??= setInterval(() => setNow(Date.now()), everyMs);
    };
    const stopTicking = () => {
      if (id) clearInterval(id);
      id = null;
    };
    startTicking();
    const sub = AppState.addEventListener('change', (s) => (s === 'active' ? startTicking() : stopTicking()));
    return () => {
      stopTicking();
      sub.remove();
    };
  }, [everyMs, enabled]);
  return now;
}

// Pure formatters live in lib/elapsed.ts (testable without React Native); re-exported here.
export { formatElapsed, formatElapsedMs } from './elapsed';
