import { haptic } from '../../lib/haptics';
import type { ActiveWorkoutStore } from './active';
import { workoutTimer } from './timer';
import { timedSec, type SetRef } from './timerRun';

/**
 * Timing a set (ADR 0071): the clock runs, and stopping it writes the time into the set, ticks it and
 * starts its rest. A countdown that reaches zero does so by itself. Lives beside the timer, not in a
 * screen, so it works wherever the user is in the app.
 */

/** The end's long tone plays this long; the rest that follows would cut it short. */
const TONE_MS = 1000;

const heard = new Set<(set: SetRef) => void>();
/** Calls `fn` when a timed set was written down (the workout screen moves on to the next exercise). */
export function onTimedSet(fn: (set: SetRef) => void): () => void {
  heard.add(fn);
  return () => heard.delete(fn);
}

/** Stops the clock and writes the set down, true; with nothing on it yet (still getting into place) it only stops, false. */
export function finishTimedSet(active: ActiveWorkoutStore, now = Date.now()): boolean {
  const run = workoutTimer.get();
  if (!run?.set) return false;
  const { exerciseId, setId } = run.set;
  const set = active.getState().workout?.exercises.find((e) => e.id === exerciseId)?.sets.find((s) => s.id === setId);
  const sec = timedSec(run, now);
  // The app may have been asleep since: the set ended, and its rest began, when the clock said so.
  const endedAt = run.mode === 'countdown' ? Math.min(now, run.endsAt) : (run.pausedAt ?? now);
  const log = sec > 0 && set && !set.doneAt;
  if (log && set.restSec && endedAt + set.restSec * 1000 > now) workoutTimer.countdown(run.workoutId, set.restSec, { exerciseId, setId }, endedAt);
  else workoutTimer.reset();
  if (!log) return false;
  haptic('tick');
  void active.actions.logTime(exerciseId, setId, sec, endedAt).then((saved) => {
    if (saved) for (const fn of heard) fn({ exerciseId, setId });
    // Refused (said on the screen): a set that isn't done has no rest.
    else workoutTimer.cancelRestFor(setId);
  });
  return true;
}

/** Mounted once in the signed-in app. Returns stop. */
export function startSetTiming(active: ActiveWorkoutStore): () => void {
  let end: ReturnType<typeof setTimeout> | undefined;
  const follow = () => {
    clearTimeout(end);
    const run = workoutTimer.get();
    if (run?.mode !== 'countdown' || !run.set) return;
    end = setTimeout(() => workoutTimer.get() === run && finishTimedSet(active), run.endsAt + TONE_MS - Date.now());
  };
  /** Nothing goes on beeping or speaking for a workout that ended, or for a set that was ticked or removed meanwhile. */
  const check = () => {
    const run = workoutTimer.get();
    if (!run) return;
    const w = active.getState().workout;
    const set = run.set && w?.exercises.find((e) => e.id === run.set!.exerciseId)?.sets.find((s) => s.id === run.set!.setId);
    if (w?.id !== run.workoutId || (run.set && (!set || set.doneAt))) workoutTimer.reset();
  };
  const subs = [workoutTimer.subscribe(follow), active.subscribe(check)];
  follow();
  return () => {
    clearTimeout(end);
    subs.forEach((stop) => stop());
  };
}
