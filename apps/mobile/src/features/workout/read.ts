import { aggregateTables, type Where, type Workout } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { SQL_IN_CHUNK } from '../../data/store';

/**
 * Reading workouts from their rows (ADR 0047). A workout is the `workouts` row and its children; the
 * running one is a row too (`ended_at` null), so every history read asks for finished ones. Many at
 * once read one query per table, never one per workout.
 */
export const WORKOUT_TABLES = aggregateTables('workout');

const NEWEST = [
  ['started_at', 'desc'],
  ['id', 'desc'],
] as const;

/** Finished workouts matching `where`, newest first. */
export function finishedWorkouts(engine: Engine, where: Where = {}, limit?: number): Workout[] {
  return engine.aggregates('workout', { ...where, ended_at: { ne: null } }, NEWEST, { limit }).map((x) => x.value);
}

/** Finished workouts that hold an exercise, newest first: the newest `limit` are found in SQL, then read whole. */
export function workoutsWith(engine: Engine, exerciseId: string, limit?: number): Workout[] {
  const ids = engine.sql
    .getAllSync<{ id: string }>(
      `SELECT w.id FROM workouts w WHERE w.owner_id = ? AND w.ended_at IS NOT NULL
         AND EXISTS (SELECT 1 FROM workout_exercises e WHERE e.owner_id = w.owner_id AND e.workout_id = w.id AND e.exercise_id = ?)
       ORDER BY w.started_at DESC, w.id DESC${limit == null ? '' : ' LIMIT ?'}`,
      engine.owner,
      exerciseId,
      ...(limit == null ? [] : [limit]),
    )
    .map((r) => r.id);
  const out: Workout[] = [];
  for (let i = 0; i < ids.length; i += SQL_IN_CHUNK) out.push(...finishedWorkouts(engine, { id: { in: ids.slice(i, i + SQL_IN_CHUNK) } }));
  return out;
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
  return engine.finishedRev();
}
