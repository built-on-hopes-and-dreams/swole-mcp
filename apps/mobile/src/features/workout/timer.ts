import { createStore, useStore } from 'zustand';
import type { Timer } from '@swole/shared';
import { WorkoutAlert } from '../../../modules/workout-alert';
import { runFrom, soundsOf, type SetRef, type TimerRun } from './timerRun';

export type { SetRef, TimerRun } from './timerRun';

/**
 * The one workout timer, shared by the header (WorkoutTimer), the live timer sheet, the rest lines and
 * timed sets. In memory only: it outlives screen changes but not an app restart. Tagged with the
 * workout it belongs to, so a timer left over from a finished workout never shows on the next one.
 *
 * What it beeps and says is worked out from the run (timerRun.ts) and handed whole to the native side
 * (modules/workout-alert), so a busy JS thread or a locked phone cannot make it late.
 * Countdown: "Done" shows for DONE_MS, then clears; one that times a set stays until `setTiming.ts` has
 * written the set down. `total` moves with +/- adjustments, so the ring (remaining / total) stays continuous.
 */
export const DONE_MS = 4000;

const timerStore = createStore<{ run: TimerRun | null }>(() => ({ run: null }));

WorkoutAlert?.prepare();
let clearTimer: ReturnType<typeof setTimeout> | undefined;
timerStore.subscribe(({ run }, prev) => {
  if (run === prev.run) return;
  clearTimeout(clearTimer);
  const sounds = run && soundsOf(run, Date.now());
  if (sounds) WorkoutAlert?.schedule(JSON.stringify(sounds));
  else WorkoutAlert?.cancel();
  // "Done" is a moment, not a state: clear it a few seconds after zero.
  if (run?.mode === 'countdown' && !run.set)
    clearTimer = setTimeout(() => {
      if (timerStore.getState().run === run) timerStore.setState({ run: null });
    }, run.endsAt + DONE_MS - Date.now());
});

export const workoutTimer = {
  /** The timer now, and changes to it (the workout notification follows it). */
  get: () => timerStore.getState().run,
  subscribe: (fn: (run: TimerRun | null) => void) => timerStore.subscribe((s, prev) => s.run !== prev.run && fn(s.run)),
  stopwatch: (workoutId: string, set?: SetRef) => timerStore.setState({ run: { workoutId, mode: 'stopwatch', since: Date.now(), ...(set ? { set } : {}) } }),
  /** `from`: when it began, for a rest that started while the app was asleep. */
  countdown: (workoutId: string, sec: number, rest?: SetRef, from = Date.now()) =>
    timerStore.setState({ run: { workoutId, mode: 'countdown', endsAt: from + sec * 1000, total: sec, rest } }),
  /** The rest after a ticked set. It never takes the clock from a set that is being timed. */
  rest: (workoutId: string, sec: number, after: SetRef) => {
    if (!timerStore.getState().run?.set) workoutTimer.countdown(workoutId, sec, after);
  },
  /** One of the user's timers (ADR 0071), maybe timing a set. */
  start: (t: Timer, o: { workoutId: string; targetSec?: number | null; set?: SetRef; thenRestSec?: number | null }) => timerStore.setState({ run: runFrom(t, { ...o, now: Date.now() }) }),
  /** +/- seconds on a running countdown. Never below 1 s left; a finished one is not revived. */
  adjust: (deltaSec: number) => {
    const r = timerStore.getState().run;
    if (r?.mode !== 'countdown') return;
    const now = Date.now();
    if (r.endsAt <= now) return;
    const endsAt = Math.max(now + 1000, r.endsAt + deltaSec * 1000);
    const applied = (endsAt - r.endsAt) / 1000;
    timerStore.setState({ run: { ...r, endsAt, total: Math.max(1, r.total + applied) } });
  },
  /** Stopwatch: freeze the time (kept until reset). Countdown: end it. */
  stop: () => {
    const r = timerStore.getState().run;
    if (r?.mode === 'stopwatch') {
      if (r.pausedAt == null) timerStore.setState({ run: { ...r, pausedAt: Date.now() } });
    } else timerStore.setState({ run: null });
  },
  /** Continue a stopped stopwatch from where it was. */
  resume: () => {
    const r = timerStore.getState().run;
    if (r?.mode !== 'stopwatch' || r.pausedAt == null) return;
    const { pausedAt, ...rest } = r;
    timerStore.setState({ run: { ...rest, since: r.since + (Date.now() - pausedAt) } });
  },
  reset: () => timerStore.setState({ run: null }),
  /** Unticking a set takes back the rest it started. */
  cancelRestFor: (setId: string) => {
    const r = timerStore.getState().run;
    if (r?.mode === 'countdown' && r.rest?.setId === setId) timerStore.setState({ run: null });
  },
};

/** The running timer for this workout, or null. */
export function useWorkoutTimer(workoutId: string | undefined): TimerRun | null {
  return useStore(timerStore, (s) => (s.run && s.run.workoutId === workoutId ? s.run : null));
}

/**
 * The countdown resting after this set, or null. Every set row asks, so it selects only its own:
 * a new rest then re-renders the two rows it moves between, not every row of the workout.
 */
export function useRestAfter(workoutId: string | undefined, setId: string): Extract<TimerRun, { mode: 'countdown' }> | null {
  return useStore(timerStore, (s) =>
    s.run && s.run.workoutId === workoutId && s.run.mode === 'countdown' && s.run.rest?.setId === setId ? s.run : null,
  );
}

/** The set being timed among an exercise's own, or null (only its card re-renders). */
export function useTimedSet(workoutId: string | undefined, exerciseId: string): string | null {
  return useStore(timerStore, (s) => (s.run && s.run.workoutId === workoutId && s.run.set?.exerciseId === exerciseId ? s.run.set.setId : null));
}
