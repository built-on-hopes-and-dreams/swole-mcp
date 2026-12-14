import {
  dateKeyAt,
  doneOccurrences,
  replanRoutine,
  resolveRoutine,
  routinePlanKey,
  routineSchema,
  type DoneOccurrences,
  type Routine,
  type ScheduledRef,
  type ScheduledWorkout,
} from '@swole/shared';
import type { LocalDb } from '../../data/local';
import { enqueue } from '../../data/outbox';

/**
 * Workout routines on the phone (ADR 0025): the `routines` table, written locally first and
 * queued for sync like templates. Deleting keeps the document (workouts done for it still name
 * it). Saving an edit runs `replanRoutine`, so a plan changed part way keeps what already happened.
 */

export interface StoredRoutine {
  routine: Routine;
  deleted: boolean;
}

/** The running workout, as far as routines care. */
export interface RunningScheduled {
  get: () => { scheduled: ScheduledRef | null; templateId: string | null } | null;
  set: (scheduled: ScheduledRef | null) => void;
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
   * Saves a new routine or an edit. An edit that moves workouts keeps what already happened
   * (replanRoutine); a workout running for the old plan is pointed at today's under the new one.
   */
  save: (next: Routine) => Routine;
  /** Ends it today: nothing after today, no more reminders. Kept, with its history. */
  end: (id: string) => Routine | null;
  remove: (id: string) => void;
  restore: (id: string) => Routine | null;
}

const parse = (doc: string): Routine | null => {
  const r = routineSchema.safeParse(JSON.parse(doc));
  return r.success ? r.data : null;
};

export function createRoutineStore(
  db: LocalDb,
  o: { kick: () => void; running?: RunningScheduled; now?: () => number },
): RoutineStore {
  const now = o.now ?? Date.now;

  const get = (id: string): StoredRoutine | null => {
    const r = db.sql.getFirstSync<{ doc: string; deleted_at: string | null }>('SELECT doc, deleted_at FROM routines WHERE id = ?', id);
    const routine = r ? parse(r.doc) : null;
    return routine ? { routine, deleted: r!.deleted_at != null } : null;
  };
  const live = () =>
    db.sql
      .getAllSync<{ doc: string }>('SELECT doc FROM routines WHERE deleted_at IS NULL ORDER BY updated_at DESC')
      .map((r) => parse(r.doc))
      .filter((x): x is Routine => x !== null);
  const workoutsFor = (routineId: string): ScheduledWorkout[] =>
    db.sql
      .getAllSync<{ started_at: string; ended_at: string | null; occurrence: number | null }>(
        `SELECT started_at, ended_at, json_extract(doc, '$.scheduled.occurrence') AS occurrence
         FROM workouts WHERE deleted_at IS NULL AND json_extract(doc, '$.scheduled.routineId') = ?`,
        routineId,
      )
      .flatMap((w) => (w.occurrence == null ? [] : [{ startedAt: w.started_at, endedAt: w.ended_at, scheduled: { routineId, occurrence: w.occurrence } }]));
  const doneByRoutine = (routines: readonly Routine[]) => new Map(routines.map((r) => [r.id, doneOccurrences(r, workoutsFor(r.id))]));

  const write = (r: Routine) => {
    db.write(() => {
      db.sql.runSync(
        `INSERT INTO routines (id, doc, updated_at, deleted_at) VALUES (?, ?, ?, NULL)
         ON CONFLICT (id) DO UPDATE SET doc = excluded.doc, updated_at = excluded.updated_at, deleted_at = NULL`,
        r.id,
        JSON.stringify(r),
        r.updatedAt,
      );
      enqueue(db, { entity: 'routine', id: r.id, op: 'upsert', doc: r, updatedAt: r.updatedAt });
    });
    db.changed('routines', 'outbox');
    db.afterCommit(o.kick);
  };

  const save = (input: Routine): Routine => {
    const prev = get(input.id)?.routine ?? null;
    const zone = prev?.timeZone ?? input.timeZone;
    const today = dateKeyAt(now(), zone);
    const done = prev ? doneOccurrences(prev, workoutsFor(prev.id)) : new Map<number, string>();
    const out = routineSchema.parse({ ...replanRoutine(prev, input, done, today), updatedAt: new Date(now()).toISOString() });
    write(out);
    // An edit can move the plan under a workout running for it: keep it on today's workout for
    // the same template under the new plan, or stop it counting for the routine.
    const run = o.running?.get();
    if (prev && run?.scheduled?.routineId === out.id && routinePlanKey(prev) !== routinePlanKey(out)) {
      const due = resolveRoutine(out, doneOccurrences(out, workoutsFor(out.id)), dateKeyAt(now(), out.timeZone)).occurrences.filter(
        (x) => x.status === 'due' && x.templateId === run.templateId,
      );
      const pick = due.find((x) => x.occurrence === run.scheduled!.occurrence) ?? due[0] ?? null;
      if (pick?.occurrence !== run.scheduled.occurrence) o.running!.set(pick ? { routineId: out.id, occurrence: pick.occurrence } : null);
    }
    return out;
  };

  const end = (id: string): Routine | null => {
    const cur = get(id);
    if (!cur || cur.deleted || cur.routine.endedAt) return cur?.routine ?? null;
    const at = new Date(now()).toISOString();
    const r = { ...cur.routine, endedAt: at, updatedAt: at };
    write(r);
    return r;
  };

  const remove = (id: string) => {
    const cur = get(id);
    if (!cur || cur.deleted) return;
    const at = new Date(now()).toISOString();
    db.write(() => {
      db.sql.runSync('UPDATE routines SET deleted_at = ?, updated_at = ? WHERE id = ?', at, at, id);
      // The last document goes with the delete: one the server never saw is kept as a tombstone.
      enqueue(db, { entity: 'routine', id, op: 'delete', doc: cur.routine, updatedAt: at });
    });
    db.changed('routines', 'outbox');
    db.afterCommit(o.kick);
  };

  const restore = (id: string): Routine | null => {
    const cur = get(id);
    if (!cur) return null;
    if (!cur.deleted) return cur.routine;
    const r = { ...cur.routine, updatedAt: new Date(now()).toISOString() };
    write(r);
    return r;
  };

  return { get, live, workoutsFor, doneByRoutine, save, end, remove, restore };
}
