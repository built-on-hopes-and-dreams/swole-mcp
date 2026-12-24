import { compareInstants, factsOrLogged, rankWorkout, workoutEntries, type Board, type PerfEntry, type PerfFacts, type Workout, type WorkoutRanks } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { workoutsWith } from '../workout/read';
import type { ExerciseLibrary } from '../exercises/library';

/**
 * Ranks against the phone's log (ADR 0024). RN-free: the active workout store and node tests use it.
 * The library gives each exercise's facts as they are now; a workout's own weigh-in wins over the
 * profile's body mass for its bodyweight sets.
 */
export type FactsLibrary = Pick<ExerciseLibrary, 'get' | 'counted'>;

export const lookupFacts =
  (library: FactsLibrary) =>
  (id: string): PerfFacts | undefined => {
    const e = library.get(id);
    return e ? { metrics: e.metrics, bodyFraction: e.bodyFraction } : undefined;
  };

/** Finished workouts with the exercise that started before `w` (by start, then id), not `w` itself. */
export function workoutsBefore(engine: Engine, exerciseId: string, w: Pick<Workout, 'id' | 'startedAt'>): Workout[] {
  return workoutsWith(engine, exerciseId).filter((x) => {
    const d = compareInstants(x.startedAt, w.startedAt);
    return x.id !== w.id && (d < 0 || (d === 0 && x.id < w.id));
  });
}

/** Every board entry of an exercise's earlier workouts. */
export function entriesBefore(engine: Engine, library: FactsLibrary, exerciseId: string, w: Pick<Workout, 'id' | 'startedAt'>, fallbackBodyMassKg: number | null): PerfEntry[] {
  const factsOf = factsOrLogged(lookupFacts(library));
  return workoutsBefore(engine, exerciseId, w).flatMap((x) => workoutEntries(x, exerciseId, factsOf(exerciseId, x), x.bodyMassKg ?? fallbackBodyMassKg, library.counted()));
}

/** Ranks of every set and session total of `w`, against the workouts before it. */
export function rankAgainstLog(engine: Engine, library: FactsLibrary, w: Workout, fallbackBodyMassKg: number | null, history?: (exerciseId: string) => readonly PerfEntry[] | Board): WorkoutRanks {
  return rankWorkout(
    w,
    history ?? ((id) => entriesBefore(engine, library, id, w, fallbackBodyMassKg)),
    factsOrLogged(lookupFacts(library)),
    w.bodyMassKg ?? fallbackBodyMassKg,
    library.counted(),
  );
}
