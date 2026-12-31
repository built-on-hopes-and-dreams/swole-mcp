import { useMemo } from 'react';
import {
  dateKeyAt,
  doneOccurrences,
  nextWorkouts,
  resolveRoutine,
  routineOverview,
  type DateKey,
  type DoneOccurrences,
  type DueWorkout,
  type Routine,
  type RoutineDay,
  type RoutineOverview,
  type ScheduledWorkout,
} from '@swole/shared';
import type { Engine } from '../../data/engine';
import { useLocal } from '../../data/hooks';
import { useClockValue } from '../../lib/useNow';
import { useUserScope } from '../../user/UserScope';
import { WORKOUT_TABLES, finishedRev } from '../workout/read';
import { ROUTINE_TABLES, scheduledWorkouts } from './routines';

/** Routines and the finished workouts done for them, read again when either changes (never on the running workout's ticks). */
function useRoutineData<T>(read: (engine: Engine) => T, deps: readonly unknown[] = []): T {
  const { engine } = useUserScope();
  return useLocal(engine, [...ROUTINE_TABLES, ...WORKOUT_TABLES], () => read(engine), deps, () => `${engine.version(ROUTINE_TABLES)}|${finishedRev(engine)}`);
}
const liveRoutines = (engine: Engine) => engine.aggregates('routine', { archived_at: null }, [['updated_at', 'desc']]).map((x) => x.value);

const doneFor = (routines: readonly Routine[], scheduled: Map<string, ScheduledWorkout[]>): Map<string, DoneOccurrences> =>
  new Map(routines.map((r) => [r.id, doneOccurrences(r, scheduled.get(r.id) ?? [])]));

/**
 * Today's date in each routine's own zone, checked each minute while the app is open: re-renders
 * only when a date changes (at midnight there), so "today" moves on without redrawing every minute.
 */
const NO_ROUTINES: readonly Routine[] = [];
const useDays = (routines: readonly Routine[]) => useClockValue(60_000, (now) => routines.map((r) => dateKeyAt(now, r.timeZone)).join(','));

export interface RoutineRow {
  routine: Routine;
  overview: RoutineOverview;
}

/** The routines on the go or to come, with the workouts done for them; `days` moves when a date changes. */
function useLiveRoutines() {
  const data = useRoutineData((engine) => ({ routines: liveRoutines(engine), scheduled: scheduledWorkouts(engine) }));
  return { data, days: useDays(data.routines) };
}

/** The user's routines with where each stands; running ones first. Local db: instant. */
export function useRoutines(): RoutineRow[] {
  const { data, days } = useLiveRoutines();
  return useMemo(() => {
    const now = Date.now();
    const done = doneFor(data.routines, data.scheduled);
    const rank = { running: 0, 'not-started': 1, finished: 2 } as const;
    return data.routines
      .map((routine) => {
        const today = dateKeyAt(now, routine.timeZone);
        return { routine, overview: routineOverview(routine, resolveRoutine(routine, done.get(routine.id)!, today), today) };
      })
      .sort((a, b) => rank[a.overview.state] - rank[b.overview.state]);
  }, [data, days]); // eslint-disable-line react-hooks/exhaustive-deps -- `days` is when "today" changes
}

export interface PlannedDay extends RoutineDay {
  routine: Routine;
}

/** What routines have for each day, across all of them: planned, missed and skipped. A workout that was done is in the history itself. */
export function usePlannedDays(): ReadonlyMap<DateKey, readonly PlannedDay[]> {
  const rows = useRoutines();
  return useMemo(() => {
    const out = new Map<DateKey, PlannedDay[]>();
    for (const { routine, overview } of rows)
      for (const d of overview.days) {
        if (d.status === 'done') continue;
        out.set(d.date, [...(out.get(d.date) ?? []), { ...d, routine }]);
      }
    return out;
  }, [rows]);
}

/** One routine with its plan, deleted ones included. */
export function useRoutine(id: string | null | undefined): (RoutineRow & { deleted: boolean; version: string; /** The day it is in the routine's own zone. */ today: DateKey }) | null {
  const data = useRoutineData(
    (engine) => {
      const e = id ? engine.aggregate('routine', { id }) : null;
      return e ? { routine: e.value, deleted: e.root.archived_at != null, version: String(e.root.version), scheduled: scheduledWorkouts(engine, e.value.id).get(e.value.id) ?? [] } : null;
    },
    [id],
  );
  const days = useDays(data ? [data.routine] : NO_ROUTINES);
  return useMemo(() => {
    if (!data) return null;
    const today = dateKeyAt(Date.now(), data.routine.timeZone);
    const overview = routineOverview(data.routine, resolveRoutine(data.routine, doneOccurrences(data.routine, data.scheduled), today), today);
    return { routine: data.routine, deleted: data.deleted, version: data.version, overview, today };
  }, [data, days]); // eslint-disable-line react-hooks/exhaustive-deps -- `days` is when "today" changes
}

/** What routines have for today (or next), across all of them, for Home. */
export function useNextRoutineWorkouts(): DueWorkout[] {
  const { data, days } = useLiveRoutines();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `days` is when "today" changes
  return useMemo(() => nextWorkouts(data.routines, doneFor(data.routines, data.scheduled), Date.now()), [data, days]);
}
