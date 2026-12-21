import type { DateKey, Workout } from '@swole/shared';
import { useLocal } from '../../data/hooks';
import { useUserScope } from '../../user/UserScope';
import { useFinishedLocal } from '../workout/history';
import { finishedWorkouts } from '../workout/read';
import { dayMarks, MARK_TABLES, type DayMarks } from './marks';
import { gridSpan, monthGrid, type MonthKey } from './month';

/**
 * When the first finished workout started (ISO), or null with none. The calendar's arrows go back
 * as far as its month. Read again on every change to a finished workout, so one an agent logs for an
 * earlier month through MCP opens that month at once.
 */
export function useFirstWorkoutStart(): string | null {
  const { engine } = useUserScope();
  return useFinishedLocal(() => engine.sql.getFirstSync<{ first: string | null }>('SELECT MIN(started_at) AS first FROM workouts WHERE ended_at IS NOT NULL')?.first ?? null);
}

/**
 * The finished workouts on a month's page (its six weeks) in `tz`, so a workout an agent logs,
 * changes or deletes through MCP shows on the calendar as it syncs. The query takes a day either side
 * and the page sorts each workout by its own day in `tz`.
 */
export function useMonthWorkouts(month: MonthKey, tz: string): Workout[] {
  const { engine } = useUserScope();
  return useFinishedLocal(() => {
    const { from, to } = gridSpan(month, tz);
    const day = 86_400_000;
    return finishedWorkouts(engine, { started_at: { gte: new Date(from - day).toISOString(), lt: new Date(to + day).toISOString() } })
      .reverse()
      .filter((w) => {
        const at = Date.parse(w.startedAt);
        return at >= from && at < to;
      });
  }, [month, tz]);
}

/**
 * Food, sleep and weigh-in marks for a month's page (lifestyle X-4), kept live: a food entry, sleep
 * or weigh-in an agent logs through MCP marks its day as it syncs.
 */
export function useMonthMarks(month: MonthKey): Map<DateKey, DayMarks> {
  const { engine } = useUserScope();
  return useLocal(
    engine,
    MARK_TABLES,
    () => {
      const grid = monthGrid(month);
      return dayMarks(engine, grid[0]!.day, grid[grid.length - 1]!.day);
    },
    [month],
  );
}
