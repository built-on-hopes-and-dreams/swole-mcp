import { aggregateTables, doneOccurrences, routineEdits, type DoneOccurrences, type Routine, type ScheduledWorkout } from '@swole/shared';
import type { Engine } from '../../data/engine';

/**
 * Workout routines on the phone (ADR 0025): read from their rows, every change a command (ADR 0048).
 * Deleting archives (workouts done for it still name it). Saving an edit sends the fields that changed
 * (`routineEdits`); the handler replans (`replanRoutine`), so a plan changed part way keeps what already
 * happened, and points a workout running for the old plan at today's under the new one.
 */

export const ROUTINE_TABLES = aggregateTables('routine');

export interface StoredRoutine {
  routine: Routine;
  deleted: boolean;
  /** Its stored version (a change number), for "changed elsewhere". */
  version: string;
}

export interface RoutineStore {
  get: (id: string) => StoredRoutine | null;
  /** Routines not deleted, newest change first. */
  live: () => Routine[];
  /** Finished workouts done for a routine, as `doneOccurrences` reads them. */
  workoutsFor: (routineId: string) => ScheduledWorkout[];
  /** The occurrences of each routine that are done, by routine id. */
  doneByRoutine: (routines: readonly Routine[]) => Map<string, DoneOccurrences>;
  /**
   * Saves a new routine or an edit: what changed since `base` (the routine as the form was filled
   * from it; null for a new one). Resolves with the routine's id.
   */
  save: (next: Routine, base: Routine | null) => Promise<string>;
  /** Ends it today: nothing after today, no more reminders. Kept, with its history. */
  end: (id: string) => void;
  remove: (id: string) => void;
  restore: (id: string) => void;
}

/** Finished workouts done for any routine, by routine id: one read for every routine on a screen. */
export function scheduledWorkouts(engine: Engine, routineId?: string): Map<string, ScheduledWorkout[]> {
  const out = new Map<string, ScheduledWorkout[]>();
  for (const w of engine.read('workouts', { ended_at: { ne: null }, routine_id: routineId ?? { ne: null } })) {
    const id = String(w.routine_id);
    const list = out.get(id) ?? [];
    list.push({ startedAt: String(w.started_at), endedAt: String(w.ended_at), scheduled: { routineId: id, occurrence: Number(w.routine_occurrence) } });
    out.set(id, list);
  }
  return out;
}

export function createRoutineStore(engine: Engine): RoutineStore {
  const warn = (what: string) => (e: unknown) => console.warn(`[routines] ${what} failed:`, e);
  const get = (id: string): StoredRoutine | null => {
    const e = engine.aggregate('routine', { id });
    return e ? { routine: e.value, deleted: e.root.archived_at != null, version: String(e.root.version) } : null;
  };
  const workoutsFor = (routineId: string) => scheduledWorkouts(engine, routineId).get(routineId) ?? [];
  return {
    get,
    live: () => engine.aggregates('routine', { archived_at: null }, [['updated_at', 'desc']]).map((x) => x.value),
    workoutsFor,
    doneByRoutine: (routines) => {
      const all = scheduledWorkouts(engine);
      return new Map(routines.map((r) => [r.id, doneOccurrences(r, all.get(r.id) ?? [])]));
    },
    save: async (next, base) => {
      const groupId = engine.uuid();
      // Deleted elsewhere while open and kept here: Save brings it back under the same id.
      const restore = base != null && get(base.id)?.deleted === true;
      let id = base?.id ?? null;
      // One transaction on the phone: a refused part leaves nothing applied.
      const edits = routineEdits(base?.id ?? '', base, next, { restore }).map((e) => ({ name: e.command, input: e.input }));
      for (const r of await engine.runAll(edits, { groupId })) id ??= (r.output as { routine?: { id: string } }).routine?.id ?? null;
      return id!;
    },
    end: (id) => void engine.run('end_routine', { routineId: id }).catch(warn('end')),
    remove: (id) => void engine.run('delete_routine', { routineId: id }).catch(warn('delete')),
    restore: (id) => void engine.run('restore_routine', { routineId: id }).catch(warn('restore')),
  };
}
