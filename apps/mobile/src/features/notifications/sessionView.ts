import { blocksOf, type CountedSets, type Workout } from '@swole/shared';
import type { TimerRun } from '../workout/timer';

/**
 * What the workout notification says (ADR 0025), from the workout and the timer. Pure, so the
 * wording is tested in Node; `session.ts` sends it to the native side when it changes.
 */
export interface SessionView {
  title: string;
  text: string;
  startedAtMs: number;
  /** 0 = not resting. */
  restEndsAtMs: number;
  restTotalMs: number;
  restText: string;
  /** The alert when it ends, with the app away. */
  restDoneTitle: string;
  restDoneText: string;
}

/** The first set not done yet, after the one just ticked when there is one. */
function nextSet(w: Workout, after?: { exerciseId: string; setId: string }) {
  // In the order it is trained: a superset's sets one after the other, whoever they belong to.
  const flat = blocksOf(w.exercises).flatMap((b) => b.turns.map((x) => ({ e: x.exercise, s: x.set, i: x.index })));
  const from = after ? flat.findIndex((x) => x.e.id === after.exerciseId && x.s.id === after.setId) + 1 : 0;
  return [...flat.slice(from), ...flat.slice(0, from)].find((x) => !x.s.doneAt) ?? null;
}

/** `counted`: the set types the user counts. */
export function sessionView(w: Workout, run: TimerRun | null, counted: CountedSets): SessionView {
  const sets = w.exercises.flatMap((e) => e.sets.filter((s) => counted.has(s.type)));
  const done = sets.filter((s) => s.doneAt).length;
  const title = w.name.trim() || 'Workout';
  const text = sets.length ? `${done} of ${sets.length} sets done` : 'Workout in progress';
  const base = { title, text, startedAtMs: Date.parse(w.startedAt), restEndsAtMs: 0, restTotalMs: 0, restText: '', restDoneTitle: '', restDoneText: '' };
  if (!run || run.workoutId !== w.id) return base;
  // A set being timed: a countdown's bar runs with it; a stopwatch says what it times.
  const timed = run.set && w.exercises.find((e) => e.id === run.set!.exerciseId);
  if (run.mode !== 'countdown') return timed && run.pausedAt == null ? { ...base, text: `Timing ${timed.name}` } : base;

  const rested = run.rest ? w.exercises.find((e) => e.id === run.rest!.exerciseId) : undefined;
  const next = nextSet(w, run.rest);
  const nextText = !next
    ? 'All sets done. Finish when you are ready.'
    : `Next: ${next.e.name}, set ${next.i + 1} of ${next.e.sets.length}`;
  return {
    ...base,
    restEndsAtMs: run.endsAt,
    restTotalMs: Math.round(run.total * 1000),
    restText: run.rest ? `Resting${rested ? ` after ${rested.name}` : ''}` : timed ? `Timing ${timed.name}` : 'Timer running',
    restDoneTitle: run.rest ? 'Rest over' : 'Time is up',
    restDoneText: run.rest ? nextText : timed ? `${timed.name}: its time is logged when you open the app.` : 'Your timer is done.',
  };
}

/** Same notification? (Only a change is sent; the native side redraws the seconds itself.) */
export const sameView = (a: SessionView | null, b: SessionView | null) => JSON.stringify(a) === JSON.stringify(b);
