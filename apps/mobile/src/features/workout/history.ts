import { workoutSchema, type Workout } from '@swole/shared';
import { useLocal } from '../../data/db';
import { outboxStatus } from '../../data/sync';
import { useUserScope } from '../../user/UserScope';

const parse = (doc: string): Workout | null => {
  const r = workoutSchema.safeParse(JSON.parse(doc));
  return r.success ? r.data : null;
};

/** Finished workouts, newest first (local db, instant). */
export function useWorkoutHistory(limit = 20): Workout[] {
  const { db } = useUserScope();
  return useLocal(
    db,
    ['workouts'],
    (sql) =>
      sql
        .getAllSync<{ doc: string }>('SELECT doc FROM workouts WHERE deleted_at IS NULL ORDER BY started_at DESC LIMIT ?', limit)
        .map((r) => parse(r.doc))
        .filter((w): w is Workout => w !== null),
    [limit],
  );
}

export function useWorkout(id: string): Workout | null {
  const { db } = useUserScope();
  return useLocal(db, ['workouts'], (sql) => {
    const r = sql.getFirstSync<{ doc: string }>('SELECT doc FROM workouts WHERE id = ?', id);
    return r ? parse(r.doc) : null;
  }, [id]);
}

/**
 * The signed-in user's finished workouts that include `exerciseId`, newest first. Local db only:
 * this is "my" history; another user's (friends) will come from the API, never from this db.
 */
export function useExerciseHistory(exerciseId: string, limit = 30): Workout[] {
  const { db } = useUserScope();
  return useLocal(
    db,
    ['workouts'],
    (sql) =>
      sql
        .getAllSync<{ doc: string }>(
          `SELECT doc FROM workouts
           WHERE deleted_at IS NULL
             AND EXISTS (SELECT 1 FROM json_each(doc, '$.exercises') e WHERE json_extract(e.value, '$.exerciseId') = ?)
           ORDER BY started_at DESC LIMIT ?`,
          exerciseId,
          limit,
        )
        .map((r) => parse(r.doc))
        .filter((w): w is Workout => w !== null),
    [exerciseId, limit],
  );
}

export function useOutboxStatus() {
  const { db } = useUserScope();
  return useLocal(db, ['outbox'], outboxStatus);
}

/** How many finished workouts there are. */
export function useWorkoutCount(): number {
  const { db } = useUserScope();
  return useLocal(db, ['workouts'], (sql) => sql.getFirstSync<{ n: number }>('SELECT COUNT(*) AS n FROM workouts WHERE deleted_at IS NULL')?.n ?? 0);
}
