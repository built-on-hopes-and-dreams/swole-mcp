import { summarizeExercise, summaryInputKey, workoutSchema, type ExerciseSummary, type SummaryFacts, type Workout } from '@swole/shared';
import type { LocalDb, Table } from '../../data/local';
import type { ExerciseLibrary } from './library';

/**
 * Per-exercise summaries (ADR 0021), cached in `exercise_stats` and made fresh on read.
 *
 * A summary depends on two things, and each has its own way of marking it stale:
 * - the workouts that hold the exercise: triggers on `workouts` add its id to `stats_dirty`
 *   for every write, whichever code made it (finish, sync pull, a later edit or delete);
 * - what the exercise is (columns, body fraction) and the body mass used for old bodyweight
 *   sets: each row keeps the key it was made with (`summaryInputKey`), and a row whose key no
 *   longer matches is rebuilt. That covers a catalogue update, an edit on this phone, an edit
 *   pulled from another phone and an app update, without any of them knowing about stats.
 */

/** Tables a stats reader should re-read on. */
export const STATS_TABLES: readonly Table[] = ['workouts', 'catalog_rows', 'exercises'];

const factsOf = (library: ExerciseLibrary, id: string): SummaryFacts | undefined => {
  const e = library.get(id);
  return e ? { metrics: e.metrics, bodyFraction: e.bodyFraction } : undefined;
};

/** Finished, not deleted workouts that hold the exercise. */
export function workoutsWith(db: LocalDb, exerciseId: string): Workout[] {
  return db.sql
    .getAllSync<{ doc: string }>(
      `SELECT doc FROM workouts
       WHERE deleted_at IS NULL AND ended_at IS NOT NULL
         AND EXISTS (SELECT 1 FROM json_each(doc, '$.exercises') e WHERE json_extract(e.value, '$.exerciseId') = ?)`,
      exerciseId,
    )
    .flatMap((r) => {
      const w = workoutSchema.safeParse(JSON.parse(r.doc));
      return w.success ? [w.data] : [];
    });
}

/** Rebuilds what is stale. Returns how many summaries it rebuilt. */
export function refreshExerciseStats(db: LocalDb, library: ExerciseLibrary, bodyMassKg: number | null): number {
  const stale = new Set(db.sql.getAllSync<{ exercise_id: string }>('SELECT exercise_id FROM stats_dirty').map((r) => r.exercise_id));
  for (const r of db.sql.getAllSync<{ exercise_id: string; input_key: string }>('SELECT exercise_id, input_key FROM exercise_stats')) {
    if (r.input_key !== summaryInputKey(factsOf(library, r.exercise_id), bodyMassKg)) stale.add(r.exercise_id);
  }
  if (stale.size === 0) return 0;
  db.write(() => {
    for (const id of stale) {
      const facts = factsOf(library, id);
      const s = summarizeExercise(id, workoutsWith(db, id), facts, bodyMassKg);
      if (s.sessions === 0) db.sql.runSync('DELETE FROM exercise_stats WHERE exercise_id = ?', id);
      else
        db.sql.runSync(
          `INSERT INTO exercise_stats (exercise_id, input_key, summary) VALUES (?, ?, ?)
           ON CONFLICT (exercise_id) DO UPDATE SET input_key = excluded.input_key, summary = excluded.summary`,
          id,
          summaryInputKey(facts, bodyMassKg),
          JSON.stringify(s),
        );
      db.sql.runSync('DELETE FROM stats_dirty WHERE exercise_id = ?', id);
    }
  });
  return stale.size;
}

/** Every exercise the user has done, fresh. Cheap when nothing changed (one small table read). */
export function readExerciseStats(db: LocalDb, library: ExerciseLibrary, bodyMassKg: number | null): Map<string, ExerciseSummary> {
  refreshExerciseStats(db, library, bodyMassKg);
  return new Map(
    db.sql
      .getAllSync<{ exercise_id: string; summary: string }>('SELECT exercise_id, summary FROM exercise_stats')
      .map((r) => [r.exercise_id, JSON.parse(r.summary) as ExerciseSummary]),
  );
}
