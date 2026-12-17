import { workoutSchema, type Workout } from '@swole/shared';
import { useLocal } from '../../data/db';
import { useUserScope } from '../../user/UserScope';
import { gridSpan, type MonthKey } from './month';

const parse = (doc: string): Workout => workoutSchema.parse(JSON.parse(doc));

/**
 * When the first finished workout started (ISO), or null with none. The calendar's arrows go back
 * as far as its month. Re-read on every change to the workouts table, so one an agent logs for an
 * earlier month through MCP opens that month at once.
 */
export function useFirstWorkoutStart(): string | null {
  const { db } = useUserScope();
  return useLocal(db, ['workouts'], (sql) => {
    const r = sql.getFirstSync<{ first: string | null }>('SELECT MIN(started_at) AS first FROM workouts WHERE deleted_at IS NULL AND ended_at IS NOT NULL');
    return r?.first ?? null;
  });
}

/**
 * The finished workouts on a month's page (its six weeks) in `tz`, from the local db, so a workout
 * an agent logs, changes or deletes through MCP shows on the calendar as it syncs. The query takes a
 * day either side and the page sorts each workout by its own day in `tz`, so stored instants in any
 * ISO form land on the right day.
 */
export function useMonthWorkouts(month: MonthKey, tz: string): Workout[] {
  const { db } = useUserScope();
  return useLocal(
    db,
    ['workouts'],
    (sql) => {
      const { from, to } = gridSpan(month, tz);
      const day = 86_400_000;
      return sql
        .getAllSync<{ doc: string }>(
          'SELECT doc FROM workouts WHERE deleted_at IS NULL AND ended_at IS NOT NULL AND started_at >= ? AND started_at < ? ORDER BY started_at',
          new Date(from - day).toISOString(),
          new Date(to + day).toISOString(),
        )
        .map((r) => parse(r.doc))
        .filter((w) => {
          const at = Date.parse(w.startedAt);
          return at >= from && at < to;
        });
    },
    [month, tz],
  );
}
