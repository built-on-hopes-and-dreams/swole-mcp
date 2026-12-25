import { useCallback, useEffect } from 'react';
import { useFrameCallback, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';
import { useTheme } from '../../theme/ThemeProvider';
import type { TimerRun } from './timer';

const LAP_MS = 60_000;

/**
 * Ring values for a running timer, computed every frame on the UI thread (no JS re-renders).
 * - Stopwatch: fills once a minute (with a goal: once by the goal), then starts over; after the first
 *   lap a faint full ring (`lapped`) stays under it.
 * - Countdown: starts full and empties once, down to zero, like the time it shows.
 *
 * A countdown that starts, is replaced, or gets +/- seconds (which keep its start, endsAt − total,
 * fixed and change only its length) eases from what the ring shows to the new reading over
 * `motion.slow`: a new countdown fills up, then empties. When it reaches zero a faint full ring
 * (`lapped`) in the finished colour marks it done.
 *
 * `eachTick`: the time the clock beside it shows, while the ring lies under a sheet. It then moves once
 * per tick instead of every frame, because each move redraws the blur over the whole page.
 */
export function useTimerRing(run: TimerRun | null, eachTick: number | null = null) {
  const slow = useTheme().motion.slow;
  const progress = useSharedValue(0);
  const lapped = useSharedValue(0);
  const mode = useSharedValue(0); // 0 idle · 1 stopwatch · 2 countdown
  const start = useSharedValue(0);
  const lapMs = useSharedValue(LAP_MS);
  const totalMs = useSharedValue(1);
  const ease = useSharedValue(0);
  const pausedAt = useSharedValue(0); // 0 = running

  useEffect(() => {
    ease.value = 0;
    if (!run) {
      mode.value = 0;
      return;
    }
    if (run.mode === 'stopwatch') {
      mode.value = 1;
      start.value = run.since;
      lapMs.value = run.goalSec ? run.goalSec * 1000 : LAP_MS;
      pausedAt.value = run.pausedAt ?? 0;
      return;
    }
    // A new countdown, a replaced one or +/- seconds: the ring eases from what it shows now to the
    // new reading, so a countdown visibly fills up first and then empties, and never jumps.
    const s = run.endsAt - run.total * 1000;
    const shown = mode.value === 2 ? progress.value : 0;
    const passed = Math.min(1, Math.max(0, (Date.now() - s) / (run.total * 1000)));
    ease.value = 1 - shown - passed;
    ease.value = withTiming(0, { duration: slow });
    mode.value = 2;
    start.value = s;
    totalMs.value = run.total * 1000;
  }, [run, ease, mode, start, lapMs, totalMs, pausedAt, progress, slow]);

  // The ring at `now`, on the UI thread. Stable, like the frame callback below: a new callback
  // each render would re-register it on the UI thread every time the timer's text changes.
  const draw = useCallback((now: number) => {
    'worklet';
    if (mode.value === 1) {
      const el = Math.max(0, (pausedAt.value || now) - start.value);
      progress.value = (el % lapMs.value) / lapMs.value;
      lapped.value = el >= lapMs.value ? 1 : 0;
    } else if (mode.value === 2) {
      // What is left, not what has passed: the ring is full at the start and empty at zero.
      const passed = (now - start.value) / totalMs.value;
      progress.value = 1 - Math.min(1, Math.max(0, passed + ease.value));
      // Done: a faint full ring in the finished colour, the ring's own "time's up".
      lapped.value = passed >= 1 ? 1 : 0;
    } else {
      progress.value = 0;
      lapped.value = 0;
    }
  }, [mode, pausedAt, start, lapMs, progress, lapped, totalMs, ease]);
  // Runs every frame only while the ring moves: a running stopwatch or a countdown (until "Done"
  // clears it). Idle or stopped, the ring is drawn once and the frame callback is off.
  const onFrame = useCallback(() => {
    'worklet';
    draw(Date.now());
  }, [draw]);
  const frame = useFrameCallback(onFrame, false);
  const moving = run !== null && !(run.mode === 'stopwatch' && run.pausedAt != null);
  const { setActive } = frame;
  const everyFrame = moving && eachTick === null;
  useEffect(() => {
    setActive(everyFrame);
    // Not moving: one drawing of where it stopped (or of nothing). Under a sheet: one per tick.
    if (!everyFrame) scheduleOnUI(draw, Date.now());
  }, [everyFrame, eachTick, run, setActive, draw]);

  return { progress, lapped };
}
