import { summarizeExercise, summaryInputKey, type ExerciseSummary, type SummaryFacts } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { WORKOUT_TABLES, workoutsWith } from '../workout/read';
import { LIBRARY_TABLES, type ExerciseLibrary } from './library';

/**
 * Per-exercise summaries (ADR 0021), cached in `exercise_stats` and made fresh on read.
 *
 * A summary depends on two things, and each has its own way of marking it stale:
 * - the workouts that hold the exercise: triggers on `workout_exercises`, `workout_sets` and
 *   `workouts` add its id to `stats_dirty` for every write, whichever code made it (finish, a pulled
 *   change, a later edit or delete);
 * - what the exercise is (columns, body fraction), the body mass used for old bodyweight sets and
 *   the set types the user counts: each row keeps the key it was made with (`summaryInputKey`), and a row whose key no
 *   longer matches is rebuilt. That covers a catalogue release, an edit on this phone, an edit
 *   pulled from another phone and an app update, without any of them knowing about stats.
 */

/** Tables a stats reader should re-read on. */
export const STATS_TABLES: readonly string[] = [...WORKOUT_TABLES, ...LIBRARY_TABLES];

const factsOf = (library: ExerciseLibrary, id: string): SummaryFacts | undefined => {
  const e = library.get(id);
  return e ? { metrics: e.metrics, bodyFraction: e.bodyFraction } : undefined;
};

/** Rebuilds what is stale. Returns how many summaries it rebuilt. */
export function refreshExerciseStats(engine: Engine, library: ExerciseLibrary, bodyMassKg: number | null): number {
  const { sql } = engine;
  const counted = library.counted();
  const stale = new Set(sql.getAllSync<{ exercise_id: string }>('SELECT exercise_id FROM stats_dirty').map((r) => r.exercise_id));
  for (const r of sql.getAllSync<{ exercise_id: string; input_key: string }>('SELECT exercise_id, input_key FROM exercise_stats')) {
    if (r.input_key !== summaryInputKey(factsOf(library, r.exercise_id), bodyMassKg, counted)) stale.add(r.exercise_id);
  }
  if (stale.size === 0) return 0;
  sql.execSync('SAVEPOINT stats');
  try {
    for (const id of stale) {
      const facts = factsOf(library, id);
      const s = summarizeExercise(id, workoutsWith(engine, id), facts, bodyMassKg, counted);
      if (s.sessions === 0) sql.runSync('DELETE FROM exercise_stats WHERE exercise_id = ?', id);
      else
        sql.runSync(
          `INSERT INTO exercise_stats (exercise_id, input_key, summary) VALUES (?, ?, ?)
           ON CONFLICT (exercise_id) DO UPDATE SET input_key = excluded.input_key, summary = excluded.summary`,
          id,
          summaryInputKey(facts, bodyMassKg, counted),
          JSON.stringify(s),
        );
      sql.runSync('DELETE FROM stats_dirty WHERE exercise_id = ?', id);
    }
    sql.execSync('RELEASE stats');
  } catch (e) {
    sql.execSync('ROLLBACK TO stats');
    sql.execSync('RELEASE stats');
    throw e;
  }
  return stale.size;
}

/** Every exercise the user has done, fresh. Cheap when nothing changed (one small table read). */
export function readExerciseStats(engine: Engine, library: ExerciseLibrary, bodyMassKg: number | null): Map<string, ExerciseSummary> {
  refreshExerciseStats(engine, library, bodyMassKg);
  return new Map(
    engine.sql.getAllSync<{ exercise_id: string; summary: string }>('SELECT exercise_id, summary FROM exercise_stats').map((r) => [r.exercise_id, JSON.parse(r.summary) as ExerciseSummary]),
  );
}
