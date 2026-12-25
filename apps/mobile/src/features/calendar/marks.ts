import type { DateKey } from '@swole/shared';
import type { Engine } from '../../data/engine';

/** What a day of the dashboard calendar shows beside its workouts (lifestyle X-4, 2.9). */
export interface DayMarks {
  /** Food: entries logged, or the day marked complete (D-7; a complete day may have no entries, a fasting day). */
  food: 'logged' | 'complete' | null;
  /** A sleep (main or nap, any source) ends on this day. */
  sleep: boolean;
  /** A weigh-in (any source) on this day. */
  weighIn: boolean;
}

/** The tables the marks read, so the calendar redraws when any of them changes (an agent's log through MCP included). */
export const MARK_TABLES = ['food_entries', 'day_statuses', 'sleep_sessions', 'body_measurements'] as const;

const daysIn = (engine: Engine, table: string, from: DateKey, to: DateKey, extra = '') =>
  new Set(
    engine.sql
      .getAllSync<{ d: string }>(`SELECT DISTINCT substr(day, 1, 10) AS d FROM main.${table} WHERE owner_id = ? AND substr(day, 1, 10) BETWEEN ? AND ?${extra}`, engine.owner, from, to)
      .map((r) => r.d),
  );

/**
 * Each day from `from` to `to` (inclusive) that has a mark, by its lifestyle day (the day each row
 * was written for, 2.3). Days with none are left out. Reads the local store only.
 */
export function dayMarks(engine: Engine, from: DateKey, to: DateKey): Map<DateKey, DayMarks> {
  const logged = daysIn(engine, 'food_entries', from, to);
  const complete = daysIn(engine, 'day_statuses', from, to, ' AND complete = 1');
  const sleep = daysIn(engine, 'sleep_sessions', from, to);
  const weighIn = daysIn(engine, 'body_measurements', from, to, " AND kind_id = 'weight'");
  const out = new Map<DateKey, DayMarks>();
  for (const d of new Set([...logged, ...complete, ...sleep, ...weighIn])) {
    out.set(d, { food: complete.has(d) ? 'complete' : logged.has(d) ? 'logged' : null, sleep: sleep.has(d), weighIn: weighIn.has(d) });
  }
  return out;
}

/** The marks in words, for the day's accessibility label: "food logged, sleep, weigh-in". */
export function marksText(m: DayMarks | undefined): string | null {
  if (!m) return null;
  const parts = [m.food === 'complete' ? 'food day complete' : m.food === 'logged' ? 'food logged' : null, m.sleep ? 'sleep' : null, m.weighIn ? 'weigh-in' : null].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}
