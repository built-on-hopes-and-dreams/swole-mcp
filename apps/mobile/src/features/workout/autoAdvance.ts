import { blocksOf, type Block, type Workout } from '@swole/shared';

/**
 * Auto-advance in the active workout (docs/features/workout.md): ticking the last open set of an
 * exercise, or of a whole superset, lets the tick play, then collapses that card and opens the next one
 * that still has an open set (wrapping to the top). Pure logic here; the screen only wires it to state and timers.
 *
 * Rules, in one place:
 * - Only a tick starts it. Deleting the last open set, adding/removing exercises, or resuming never
 *   moves cards by themselves.
 * - Any touch on the screen during the pause cancels it: the user is doing something, so nothing
 *   moves under their finger (un-tick, manual collapse/expand, scroll, field, reorder hold, add…).
 * - When it fires it re-reads the workout: the exercise must still exist and still be all done,
 *   and the keypad must be closed. Otherwise nothing happens.
 * - Leaving the app during the pause applies it at once, so you come back to the next exercise.
 * - Only the finished card collapses; other open cards stay as they are.
 */

type Exercises = Pick<Workout, 'exercises'>;

/** From the tap to the collapse: the tick's pop (theme base, 220 ms) plus a beat to see it. */
export const ADVANCE_DELAY_MS = 650;

/** Every set done. A block (an exercise, or a superset) with no sets is never done: there is nothing to tick. */
export const blockDone = (b: Pick<Block, 'turns'>) => b.turns.length > 0 && b.turns.every((x) => x.set.doneAt);

/** Still has a set to tick. */
export const hasOpenSet = (b: Pick<Block, 'turns'>) => b.turns.some((x) => !x.set.doneAt);

/** A card's exercises: one, or a superset's. */
const idsOf = (b: Block) => b.exercises.map((e) => e.id);

/**
 * Every set in the workout is done (End turns solid). Exercises with no sets don't count (finishing
 * drops them anyway), but a workout with no sets at all is not done.
 */
export function allSetsDone(w: Exercises): boolean {
  let any = false;
  for (const e of w.exercises)
    for (const s of e.sets) {
      if (!s.doneAt) return false;
      any = true;
    }
  return any;
}

export interface Advance {
  /** The finished card's exercises: it closes. */
  collapse: string[];
  /** The next card's exercises, or null when every set is done. */
  open: string[] | null;
}

/** What to do for the card `fromId` is on given the workout as it is now; null when it no longer applies. */
export function planAdvance(w: Exercises, fromId: string): Advance | null {
  const blocks = blocksOf(w.exercises);
  const i = blocks.findIndex((b) => b.exercises.some((e) => e.id === fromId));
  if (i < 0 || !blockDone(blocks[i]!)) return null;
  // The first after it with an open set, wrapping to the top.
  const next = [...blocks.slice(i + 1), ...blocks.slice(0, i)].find(hasOpenSet);
  return { collapse: idsOf(blocks[i]!), open: next ? idsOf(next) : null };
}

/** Open cards after the advance: the finished one closed, the next one open, the rest untouched. */
export function applyAdvance(openIds: ReadonlySet<string>, a: Advance): ReadonlySet<string> {
  const next = new Set(openIds);
  for (const id of a.collapse) next.delete(id);
  for (const id of a.open ?? []) next.add(id);
  return next;
}

type Timer = ReturnType<typeof setTimeout>;

/**
 * The pause between a finishing tick and the move. One pending advance at most; the screen calls
 * `ticked` after a set is ticked, `touched` on every touch start, `flush` when the app leaves the
 * foreground, and `dispose` on unmount.
 */
export function createAutoAdvance({
  read,
  busy,
  apply,
  delayMs = ADVANCE_DELAY_MS,
  later = setTimeout,
  cancel = clearTimeout,
}: {
  /** The workout as it is now. */
  read: () => Exercises | null;
  /** Something is in progress that a move would disturb (the keypad is open). */
  busy: () => boolean;
  apply: (a: Advance) => void;
  delayMs?: number;
  later?: (fn: () => void, ms: number) => Timer;
  cancel?: (t: Timer) => void;
}) {
  let pending: { from: string; timer: Timer } | null = null;

  const stop = () => {
    if (pending) cancel(pending.timer);
    pending = null;
  };

  const run = (from: string) => {
    pending = null;
    const w = read();
    if (!w || busy()) return;
    const a = planAdvance(w, from);
    if (a) apply(a);
  };

  return {
    /** A set of `exerciseId` was just ticked. Starts the pause if that finished the exercise. */
    ticked(exerciseId: string) {
      stop();
      const w = read();
      if (!w || !planAdvance(w, exerciseId)) return;
      pending = { from: exerciseId, timer: later(() => run(exerciseId), delayMs) };
    },
    /** The user touched the screen: whatever was about to move stays put. */
    touched: stop,
    /** Apply now (app going to the background). */
    flush() {
      if (!pending) return;
      const { from, timer } = pending;
      cancel(timer);
      run(from);
    },
    dispose: stop,
    /** The exercise waiting to advance, if any (for tests). */
    pending: () => pending?.from ?? null,
  };
}
