import type { Where, Workout } from '@swole/shared';
import type { Engine } from '../../data/engine';

/**
 * Reading workouts from their rows (ADR 0047). A workout is the `workouts` row and its children; the
 * running one is a row too (`ended_at` null), so every history read asks for finished ones. Many at
 * once read one query per table, never one per workout.
 */
export const WORKOUT_TABLES = ['workouts', 'workout_exercises', 'workout_exercise_metrics', 'workout_exercise_set_types', 'workout_sets', 'workout_records', 'workout_companions'] as const;

const NEWEST = [
  ['started_at', 'desc'],
  ['id', 'desc'],
] as const;

/** Finished workouts matching `where`, newest first. */
export function finishedWorkouts(engine: Engine, where: Where = {}, limit?: number): Workout[] {
  return engine.aggregates('workout', { ...where, ended_at: { ne: null } }, NEWEST, { limit }).map((x) => x.value);
}

/** Finished workouts that hold an exercise, newest first. */
export function workoutsWith(engine: Engine, exerciseId: string, limit?: number): Workout[] {
  const ids = [...new Set(engine.read('workout_exercises', { exercise_id: exerciseId }).map((r) => String(r.workout_id)))];
  const out: Workout[] = [];
  for (let i = 0; i < ids.length; i += 500) out.push(...finishedWorkouts(engine, { id: { in: ids.slice(i, i + 500) } }));
  out.sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : a.id < b.id ? 1 : -1));
  return limit == null ? out : out.slice(0, limit);
}

/** One workout (finished or running), or null. */
export function readWorkout(engine: Engine, id: string): Workout | null {
  return engine.aggregate('workout', { id })?.value ?? null;
}

/**
 * The revision of the finished workouts (data/schema.ts `finished_rev`): it moves with every write
 * that touches a finished workout, never with the running workout's ticks. Readers of history gate on
 * it, so screens kept mounted under the workout do no work while it runs (ADR 0046).
 */
export function finishedRev(engine: Engine): number {
  return engine.sql.getFirstSync<{ n: number }>('SELECT n FROM finished_rev WHERE id = 1')?.n ?? 0;
}
