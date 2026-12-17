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
 * The month's page: six weeks of seven days from Monday, so every month is as tall as the next
 * and swiping between them doesn't jump. Days outside the month fill the first and last weeks.
 */
export function monthGrid(m: MonthKey): { day: DateKey; inMonth: boolean }[] {
  const first = `${m}-01`;
  const start = addDays(first, -WEEKDAYS.indexOf(weekdayOf(first)));
  return Array.from({ length: 42 }, (_, i) => {
    const day = addDays(start, i);
    return { day, inMonth: monthOf(day) === m };
  });
}

/** The instants a month's page covers in `tz`, its first shown day's midnight to the day after its last. */
export function gridSpan(m: MonthKey, tz: string): { from: number; to: number } {
  const grid = monthGrid(m);
  return { from: epochAt(grid[0]!.day, 0, tz), to: epochAt(addDays(grid[grid.length - 1]!.day, 1), 0, tz) };
}

export interface TrainingDay {
  /** That day's workouts, in the order they started. */
  workouts: Workout[];
  /** Sets done that day, across its workouts. */
  sets: number;
}

/** Workouts by the day they started on in `tz`. */
export function trainingDays(workouts: readonly Workout[], tz: string): Map<DateKey, TrainingDay> {
  const out = new Map<DateKey, TrainingDay>();
  const sorted = [...workouts].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  for (const w of sorted) {
    const day = dateKeyAt(Date.parse(w.startedAt), tz);
    const d = out.get(day) ?? { workouts: [], sets: 0 };
    d.workouts.push(w);
    d.sets += w.exercises.reduce((n, e) => n + e.sets.filter((s) => s.doneAt).length, 0);
    out.set(day, d);
  }
  return out;
}

/**
 * How much a day was worked against the month's busiest day, 0 → 1, for the cell's fill. A day
 * with a workout and no sets counted still shows, at the lowest step.
 */
export function effortOf(day: TrainingDay | undefined, busiest: number, steps: number): number {
  if (!day || day.workouts.length === 0) return 0;
  if (busiest <= 0) return 1 / steps;
  return Math.min(steps, Math.max(1, Math.ceil((day.sets / busiest) * steps))) / steps;
}

/**
 * Month `m`'s workouts and the days they were on, and the most sets on any one day the page shows
 * (the days of the weeks either side too), so every filled day on the page scales against it.
 */
export function monthTotals(days: Map<DateKey, TrainingDay>, m: MonthKey): { workouts: number; days: number; busiest: number } {
  let workouts = 0;
  let count = 0;
  let busiest = 0;
  for (const [day, d] of days) {
    busiest = Math.max(busiest, d.sets);
    if (monthOf(day) !== m) continue;
    workouts += d.workouts.length;
    count += 1;
  }
  return { workouts, days: count, busiest };
}

/** "December 2026"; the year is left off for this year. */
export function monthTitle(m: MonthKey, thisYear: string): string {
  const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1));
  return d.toLocaleDateString('en', { month: 'long', year: m.slice(0, 4) === thisYear ? undefined : 'numeric', timeZone: 'UTC' });
}

/** "Wed 17 December". */
export function dayTitle(day: DateKey): string {
  return new Date(dayNumber(day) * 86_400_000).toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'UTC' });
}
