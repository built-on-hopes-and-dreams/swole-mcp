import { addDays, dateKeyAt, dayNumber, epochAt, weekdayOf, WEEKDAYS, type DateKey, type Workout } from '@swole/shared';

/** "2026-12": a calendar month. Sorts and compares as a string. */
export type MonthKey = string;

export const monthOf = (day: DateKey): MonthKey => day.slice(0, 7);

/** The month `n` months after `m` (n may be negative). */
export function addMonths(m: MonthKey, n: number): MonthKey {
  const [y, mo] = m.split('-').map(Number);
  const i = y! * 12 + (mo! - 1) + n;
  return `${String(Math.floor(i / 12)).padStart(4, '0')}-${String((i % 12) + 1).padStart(2, '0')}`;
}

/**
 * The month's page: every week from Monday that has a day of the month in it. Days outside the month fill the first and last weeks.
 * `six`: always six weeks, for a picker, whose arrows stand over it and mustn't move between two taps.
 */
export function monthGrid(m: MonthKey, six = false): { day: DateKey; inMonth: boolean }[] {
  const first = `${m}-01`;
  const start = addDays(first, -WEEKDAYS.indexOf(weekdayOf(first)));
  const weeks = six ? 6 : Math.ceil((dayNumber(`${addMonths(m, 1)}-01`) - dayNumber(start)) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => {
    const day = addDays(start, i);
    return { day, inMonth: monthOf(day) === m };
  });
}

/** The instants a month's page covers in `tz`, its first shown day's midnight to the day after its last. */
export function gridSpan(m: MonthKey, tz: string): { from: number; to: number } {
  const grid = monthGrid(m);
  return { from: epochAt(grid[0]!.day, 0, tz), to: epochAt(addDays(grid[grid.length - 1]!.day, 1), 0, tz) };
}

/** Workouts by the day they started on in `tz`, in the order they started. */
export function trainingDays(workouts: readonly Workout[], tz: string): Map<DateKey, Workout[]> {
  const out = new Map<DateKey, Workout[]>();
  for (const w of [...workouts].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))) {
    const day = dateKeyAt(Date.parse(w.startedAt), tz);
    out.set(day, [...(out.get(day) ?? []), w]);
  }
  return out;
}

/** "December 2026"; the year is left off for this year. */
export function monthTitle(m: MonthKey, thisYear: string): string {
  const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1));
  return d.toLocaleDateString('en', { month: 'long', year: m.slice(0, 4) === thisYear ? undefined : 'numeric', timeZone: 'UTC' });
}
