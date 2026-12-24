/**
 * The Progress tab's Together section (lifestyle B-5, S-6, 2.9): the lifts the user chose to follow,
 * kept on this phone (a display choice, like a chart range, so no account column and no agent write),
 * and each one's estimated 1-rep max per session from the same performance series the exercise page
 * draws, with the body weight each workout used.
 */
import { exerciseSeries, progressKind, relativeSeries, type LiftPoint, type Workout } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { dayOfAt } from '../body/format';
import type { ExerciseLibrary } from '../exercises/library';
import { lookupFacts, type FactsLibrary } from '../performance/records';
import { workoutsWith } from '../workout/read';

export const LIFTS_DRAFT = { kind: 'progress', id: 'lifts' } as const;

export const chosenLifts = (engine: Engine): string[] => engine.drafts.get<string[]>(LIFTS_DRAFT.kind, LIFTS_DRAFT.id) ?? [];

/** Follows a lift, or stops following it; the order chosen is the order shown. */
export function toggleLift(engine: Engine, exerciseId: string, on: boolean): void {
  const cur = chosenLifts(engine).filter((id) => id !== exerciseId);
  engine.drafts.put(LIFTS_DRAFT.kind, LIFTS_DRAFT.id, on ? [...cur, exerciseId] : cur);
}

/** Exercises with an estimated 1-rep max that the user has finished at least once, by name. */
export function liftCandidates(engine: Engine, library: Pick<ExerciseLibrary, 'get'>): { id: string; name: string }[] {
  const ids = engine.sql
    .getAllSync<{ exercise_id: string }>(
      `SELECT DISTINCT e.exercise_id FROM workout_exercises e JOIN workouts w ON w.owner_id = e.owner_id AND w.id = e.workout_id
        WHERE e.owner_id = ? AND w.ended_at IS NOT NULL`,
      engine.owner,
    )
    .map((r) => r.exercise_id);
  return ids
    .flatMap((id) => {
      const e = library.get(id);
      return e && progressKind(e) === 'e1rm' ? [{ id, name: e.name }] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export interface LiftView {
  id: string;
  name: string;
  /** Each session's best e1RM, kg, oldest first. */
  points: LiftPoint[];
  /** The same divided by the body weight that workout used (sessions without one left out). */
  relative: LiftPoint[];
}

/** One chosen lift's series from the whole log (a missing exercise shows by id with no points). */
export function liftView(id: string, workouts: readonly Workout[], library: FactsLibrary): LiftView {
  const e1rm = exerciseSeries(workouts, id, lookupFacts(library), null, library.counted()).find((s) => s.metric === 'e1rm');
  const points = (e1rm?.points ?? []).map((p) => ({ workoutId: p.workoutId, at: p.at, value: p.value }));
  const mass = new Map(workouts.map((w) => [w.id, w.bodyMassKg ?? null]));
  return { id, name: library.get(id)?.name ?? id, points, relative: relativeSeries(points, (w) => mass.get(w) ?? null) };
}

/** The chosen lifts' views and every session that had one of them (its day for the night before). */
export function liftsOf(engine: Engine, library: FactsLibrary, ids: readonly string[]): { lifts: LiftView[]; sessions: { workoutId: string; day: string }[] } {
  const sessions = new Map<string, string>();
  const lifts = ids.map((id) => {
    const workouts = workoutsWith(engine, id);
    for (const w of workouts) sessions.set(w.id, dayOfAt(w.startedAt));
    return liftView(id, workouts, library);
  });
  return { lifts, sessions: [...sessions].map(([workoutId, day]) => ({ workoutId, day })) };
}

/** The Progress tab's ranges (2.9): four and twelve whole weeks, within the reads' 92-day limit. */
export const PROGRESS_RANGES = [
  { days: 28, label: '4 weeks' },
  { days: 84, label: '12 weeks' },
] as const;
