import { useMemo } from 'react';
import {
  dateKeyAt,
  doneOccurrences,
  nextWorkouts,
  resolveRoutine,
  routineOverview,
  routineSchema,
  type DoneOccurrences,
  type DueWorkout,
  type Routine,
  type RoutineOverview,
  type ScheduledWorkout,
} from '@swole/shared';
import { useLocal } from '../../data/db';
import { useNow } from '../../lib/useNow';
import { useUserScope } from '../../user/UserScope';

const parse = (doc: string): Routine | null => {
  const r = routineSchema.safeParse(JSON.parse(doc));
  return r.success ? r.data : null;
};

/** Workouts done for any routine, by routine id. One read for every routine on a screen. */
function readScheduled(sql: Parameters<Parameters<typeof useLocal>[2]>[0]): Map<string, ScheduledWorkout[]> {
  const out = new Map<string, ScheduledWorkout[]>();
  for (const w of sql.getAllSync<{ started_at: string; ended_at: string | null; routine_id: string; occurrence: number }>(
    `SELECT started_at, ended_at, json_extract(doc, '$.scheduled.routineId') AS routine_id, json_extract(doc, '$.scheduled.occurrence') AS occurrence
     FROM workouts WHERE deleted_at IS NULL AND ended_at IS NOT NULL AND json_extract(doc, '$.scheduled.routineId') IS NOT NULL`,
  )) {
    const list = out.get(w.routine_id) ?? [];
    list.push({ startedAt: w.started_at, endedAt: w.ended_at, scheduled: { routineId: w.routine_id, occurrence: w.occurrence } });
    out.set(w.routine_id, list);
  }
  return out;
}

const doneFor = (routines: readonly Routine[], scheduled: Map<string, ScheduledWorkout[]>): Map<string, DoneOccurrences> =>
  new Map(routines.map((r) => [r.id, doneOccurrences(r, scheduled.get(r.id) ?? [])]));

/** Changes at midnight (checked each minute while the app is open), so "today" moves on. */
const useMinute = () => Math.floor(useNow(60_000) / 60_000) * 60_000;

export interface RoutineRow {
  routine: Routine;
  overview: RoutineOverview;
}

/** The user's routines with where each stands; running ones first. Local db: instant. */
export function useRoutines(): RoutineRow[] {
  const { db } = useUserScope();
  const now = useMinute();
  const data = useLocal(db, ['routines', 'workouts'], (sql) => ({
    routines: sql
      .getAllSync<{ doc: string }>('SELECT doc FROM routines WHERE deleted_at IS NULL ORDER BY updated_at DESC')
      .map((r) => parse(r.doc))
      .filter((r): r is Routine => r !== null),
    scheduled: readScheduled(sql),
  }));
  return useMemo(() => {
    const done = doneFor(data.routines, data.scheduled);
    const rank = { running: 0, 'not-started': 1, finished: 2 } as const;
    return data.routines
      .map((routine) => {
        const today = dateKeyAt(now, routine.timeZone);
        return { routine, overview: routineOverview(routine, resolveRoutine(routine, done.get(routine.id)!, today), today) };
      })
      .sort((a, b) => rank[a.overview.state] - rank[b.overview.state]);
  }, [data, now]);
}

/** One routine with its plan, deleted ones included. */
export function useRoutine(id: string | null | undefined): (RoutineRow & { deleted: boolean }) | null {
  const { db } = useUserScope();
  const now = useMinute();
  const data = useLocal(
    db,
    ['routines', 'workouts'],
    (sql) => {
      if (!id) return null;
      const r = sql.getFirstSync<{ doc: string; deleted_at: string | null }>('SELECT doc, deleted_at FROM routines WHERE id = ?', id);
      const routine = r ? parse(r.doc) : null;
      return routine ? { routine, deleted: r!.deleted_at != null, scheduled: readScheduled(sql).get(routine.id) ?? [] } : null;
    },
    [id],
  );
  return useMemo(() => {
    if (!data) return null;
    const today = dateKeyAt(now, data.routine.timeZone);
    const overview = routineOverview(data.routine, resolveRoutine(data.routine, doneOccurrences(data.routine, data.scheduled), today), today);
    return { routine: data.routine, deleted: data.deleted, overview };
  }, [data, now]);
}

/** What routines have for today (or next), across all of them, for Home. */
export function useNextRoutineWorkouts(): DueWorkout[] {
  const { db } = useUserScope();
  const now = useMinute();
  const data = useLocal(db, ['routines', 'workouts'], (sql) => ({
    routines: sql
      .getAllSync<{ doc: string }>('SELECT doc FROM routines WHERE deleted_at IS NULL')
      .map((r) => parse(r.doc))
      .filter((r): r is Routine => r !== null),
    scheduled: readScheduled(sql),
  }));
  return useMemo(() => nextWorkouts(data.routines, doneFor(data.routines, data.scheduled), now), [data, now]);
}
