import { createStore, useStore } from 'zustand';
import { scheduleAlert } from './timerAlert';

/**
 * The one workout timer, shared by the header (WorkoutTimer), the live timer sheet and the rest
 * lines. In memory only: it outlives screen changes but not an app restart. Tagged with the
 * workout it belongs to, so a timer left over from a finished workout never shows on the next one.
 *
 * Countdown: the last 3 s beep + vibrate (timerAlert.ts); "Done" shows for DONE_MS, then clears.
 * `total` moves with +/- adjustments, so progress = 1 - remaining / total stays continuous.
 */
export type TimerRun =
  /** Elapsed = (pausedAt ?? now) − since. Stop pauses (time kept); resume shifts `since`; reset clears. */
  | { workoutId: string; mode: 'stopwatch'; since: number; pausedAt?: number }
  | {
      workoutId: string;
      mode: 'countdown';
      endsAt: number;
      total: number;
      /** Set when it is the rest after a ticked set. */
      rest?: { exerciseId: string; setId: string };
    };

export const DONE_MS = 4000;

const timerStore = createStore<{ run: TimerRun | null }>(() => ({ run: null }));

let clearTimer: ReturnType<typeof setTimeout> | undefined;
timerStore.subscribe(({ run }, prev) => {
  if (run === prev.run) return;
  clearTimeout(clearTimer);
  if (run?.mode === 'countdown') {
    scheduleAlert(run.endsAt);
    // "Done" is a moment, not a state: clear it a few seconds after zero.
    clearTimer = setTimeout(() => {
      if (timerStore.getState().run === run) timerStore.setState({ run: null });
    }, run.endsAt + DONE_MS - Date.now());
  } else scheduleAlert(null);
});

export const workoutTimer = {
  /** The timer now, and changes to it (the workout notification follows it). */
  get: () => timerStore.getState().run,
  subscribe: (fn: (run: TimerRun | null) => void) => timerStore.subscribe((s, prev) => s.run !== prev.run && fn(s.run)),
  stopwatch: (workoutId: string) => timerStore.setState({ run: { workoutId, mode: 'stopwatch', since: Date.now() } }),
  countdown: (workoutId: string, sec: number, rest?: { exerciseId: string; setId: string }) =>
    timerStore.setState({ run: { workoutId, mode: 'countdown', endsAt: Date.now() + sec * 1000, total: sec, rest } }),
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
    timerStore.setState({ run: { workoutId: r.workoutId, mode: 'stopwatch', since: r.since + (Date.now() - r.pausedAt) } });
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
