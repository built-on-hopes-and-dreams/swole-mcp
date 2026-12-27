import { blocksOf, type Block, type Workout } from '@swole/shared';

/**
 * Auto-advance in the active workout (docs/features/workout.md): ticking the last open set of an
 * exercise, or of a whole superset, lets the tick play, then collapses that card and opens the next one
 * that still has an open set (wrapping to the top). Pure logic here; the screen only wires it to state and timers.
 *
 * Rules, in one place:
 * - Only a tick starts it. Deleting the last open set, adding/removing exercises, or resuming never
 *   moves cards by themselves.
 * - It waits, it doesn't give up (ADR 0087). A finger on the screen, a scroll, either keyboard, an open sheet or menu
 *   and a held row put it off; it happens once the screen has been left alone for the pause.
 * - Going on elsewhere yourself (opening another card, a field or a tick there) closes the finished card and
 *   leaves the rest where you put it. Opening the finished card again keeps it open.
 * - When it fires it re-reads the workout: a card that is gone or not all done any more stays as it is.
 * - Leaving the app during the pause applies it at once, so you come back to the next exercise.
 * - Only finished cards collapse; other open cards stay as they are.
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
 * The pause between a finishing tick and the move. The screen calls `ticked` after a set is ticked, `opened` when the
 * user opens a card or goes to a field in one, `down`, `up` and `stirred` for what the fingers and the page do, `flush` when the app leaves the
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
  /** Something is in progress that a move would disturb: a keyboard, a sheet, a menu, a held row. */
  busy: () => boolean;
  apply: (a: Advance) => void;
  delayMs?: number;
  later?: (fn: () => void, ms: number) => Timer;
  cancel?: (t: Timer) => void;
}) {
  /** `from`: the finished exercises whose cards still have to close, the last one ticked at the end. `stay`: the user has gone on alone. */
  let pending: { from: readonly string[]; stay: boolean; timer: Timer } | null = null;
  /** What a finger is on: the page itself, or its scroll, which takes the touch over. */
  const touching = new Set<'finger' | 'scroll'>();

  const stop = () => {
    if (pending) cancel(pending.timer);
    pending = null;
  };
  const wait = (from: readonly string[], stay: boolean) => {
    stop();
    pending = { from, stay, timer: later(run, delayMs) };
  };
  /** The pause begins again. */
  const again = () => pending && wait(pending.from, pending.stay);

  function run() {
    if (!pending) return;
    if (touching.size || busy()) return void again();
    move();
  }
  function move() {
    if (!pending) return;
    const { from, stay } = pending;
    stop();
    const w = read();
    const plans = w ? from.map((id) => planAdvance(w, id)).filter((a) => a !== null) : [];
    if (plans.length) apply({ collapse: plans.flatMap((a) => a.collapse), open: stay ? null : plans.at(-1)!.open });
  }

  return {
    /** A set of `exerciseId` was just ticked and saved: `read` has it done. Starts the pause if that finished the exercise. */
    ticked(exerciseId: string) {
      const w = read();
      const before = pending?.from.filter((id) => id !== exerciseId) ?? [];
      if (w && planAdvance(w, exerciseId)) wait([...before, exerciseId], false);
      else if (before.length) wait(before, true);
    },
    /** The user opened the card these exercises are on, or went to a field in it. */
    opened(ids: readonly string[]) {
      if (!pending) return;
      const left = pending.from.filter((id) => !ids.includes(id));
      if (left.length) wait(left, true);
      else stop();
    },
    /** A finger is on the screen (`alone`: the only one), or drags the page. */
    down(what: 'finger' | 'scroll', alone = false) {
      // Android doesn't always tell the end of a drag it took away: the only finger on the glass means no other is.
      if (alone) touching.clear();
      touching.add(what);
    },
    up(what: 'finger' | 'scroll') {
      touching.delete(what);
      again();
    },
    /** The page moved: it may still be gliding. */
    stirred: () => void again(),
    /** Apply now (app going to the background), unless something is open: then it waits for that. */
    flush() {
      if (pending && !busy()) move();
    },
    dispose: stop,
    /** The exercise waiting to advance, if any (for tests). */
    pending: () => pending?.from.at(-1) ?? null,
  };
}
