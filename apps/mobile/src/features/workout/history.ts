import type { Workout } from '@swole/shared';
import { useLocal } from '../../data/hooks';
import { useUserScope } from '../../user/UserScope';
import { WORKOUT_TABLES, finishedRev, finishedWorkouts, readWorkout, workoutsWith } from './read';

/**
 * Reads of the user's finished workouts (local, instant). Each follows the finished workouts'
 * revision, so a change from anywhere (an agent over MCP, another phone, an edit here) shows at once
 * and the running workout's ticks cost these screens nothing.
 */
export function useFinishedLocal<T>(read: () => T, deps: readonly unknown[] = [], also: readonly string[] = []): T {
  const { engine } = useUserScope();
  return useLocal(engine, [...WORKOUT_TABLES, ...also], read, deps, () => `${finishedRev(engine)}|${also.length ? engine.version(also) : ''}`);
}

/** Finished workouts, newest first. */
export function useWorkoutHistory(limit = 20): Workout[] {
  const { engine } = useUserScope();
  return useFinishedLocal(() => finishedWorkouts(engine, {}, limit), [limit]);
}

/** One finished workout, or null (gone, or not finished). */
export function useWorkout(id: string): Workout | null {
  const { engine } = useUserScope();
  return useFinishedLocal(() => {
    const w = readWorkout(engine, id);
    return w?.endedAt ? w : null;
  }, [id]);
}

/**
 * The signed-in user's finished workouts that include `exerciseId`, newest first. Local only: this is
 * "my" history; another user's (friends) comes from the API, never from this database.
 */
export function useExerciseHistory(exerciseId: string, limit = 30): Workout[] {
  const { engine } = useUserScope();
  return useFinishedLocal(() => workoutsWith(engine, exerciseId, limit), [exerciseId, limit]);
}

/** The last version of a finished workout another writer stored (an agent, another phone), or null. */
export function useWorkoutForeignVersion(id: string): number | null {
  const { engine } = useUserScope();
  return useFinishedLocal(() => engine.foreignVersion('workouts', { id })?.version ?? null, [id]);
}

/** How many finished workouts there are. */
export function useWorkoutCount(): number {
  const { engine } = useUserScope();
  return useFinishedLocal(() => engine.sql.getFirstSync<{ n: number }>('SELECT count(*) AS n FROM workouts WHERE ended_at IS NOT NULL')?.n ?? 0);
}
