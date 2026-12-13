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

/** 0:07, 12:34, 1:02:03 */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** 0:07.042, 12:34.500, 1:02:03.009 (a stopped stopwatch). */
export function formatElapsedMs(ms: number): string {
  const v = Math.max(0, Math.floor(ms));
  return `${formatElapsed(v)}.${String(v % 1000).padStart(3, '0')}`;
}
