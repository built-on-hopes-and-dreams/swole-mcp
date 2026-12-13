import { useEffect, useRef } from 'react';
import { useFrameCallback, useSharedValue, withTiming } from 'react-native-reanimated';
import type { TimerRun } from './timer';

const LAP_MS = 60_000;

/**
 * Ring values for a running timer, computed every frame on the UI thread (no JS re-renders).
 * - Stopwatch: fills once a minute, then starts over; after the first lap a faint full ring
 *   (`lapped`) stays under it.
 * - Countdown: fills once, from start to zero.
 *
 * +/- seconds keep the countdown's start (endsAt − total) fixed and change only its length, so the
 * fraction changes. The ring eases to the new fraction instead of jumping.
 */
export function useTimerRing(run: TimerRun | null) {
  const progress = useSharedValue(0);
  const lapped = useSharedValue(0);
  const mode = useSharedValue(0); // 0 idle · 1 stopwatch · 2 countdown
  const start = useSharedValue(0);
  const totalMs = useSharedValue(1);
  const ease = useSharedValue(0);
  const pausedAt = useSharedValue(0); // 0 = running
  const prev = useRef<TimerRun | null>(null);

  useEffect(() => {
    const was = prev.current;
    prev.current = run;
    ease.value = 0;
    if (!run) {
      mode.value = 0;
      return;
    }
    if (run.mode === 'stopwatch') {
      mode.value = 1;
      start.value = run.since;
      pausedAt.value = run.pausedAt ?? 0;
      return;
    }
    const s = run.endsAt - run.total * 1000;
    const adjusted = was?.mode === 'countdown' && was.endsAt - was.total * 1000 === s && was.total !== run.total;
    if (adjusted) {
      const now = Date.now();
      const before = Math.min(1, (now - s) / (was.total * 1000));
      const after = Math.min(1, (now - s) / (run.total * 1000));
      ease.value = before - after;
      ease.value = withTiming(0, { duration: 450 });
    }
    mode.value = 2;
    start.value = s;
    totalMs.value = run.total * 1000;
  }, [run, ease, mode, start, totalMs, pausedAt]);

  useFrameCallback(() => {
    'worklet';
    const now = Date.now();
    if (mode.value === 1) {
      const el = Math.max(0, (pausedAt.value || now) - start.value);
      progress.value = (el % LAP_MS) / LAP_MS;
      lapped.value = el >= LAP_MS ? 1 : 0;
    } else if (mode.value === 2) {
      progress.value = Math.min(1, Math.max(0, (now - start.value) / totalMs.value + ease.value));
      lapped.value = 0;
    } else {
      progress.value = 0;
      lapped.value = 0;
    }
  });

  return { progress, lapped };
}
