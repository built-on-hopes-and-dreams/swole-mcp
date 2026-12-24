/**
 * The dashboard's sliding window (ADR 0067): what was done in the last 7, 14 or 30 days, set against the
 * same number of days just before them.
 */
import { WORKOUT_STATS, addWork, muscleStimulus, stimulusByMuscle, type MuscleSlug, type SideWork, type StatContext, type Workout } from '@swole/shared';

export const WINDOWS = [7, 14, 30] as const;
export type WindowDays = (typeof WINDOWS)[number];
const DAY_MS = 86_400_000;

/** When the window before this one starts: everything the card needs was started after it. */
export const comparedSince = (now: number, days: WindowDays) => now - 2 * days * DAY_MS;

export interface Totals {
  workouts: number;
  volumeKg: number;
  /** From each workout's start to its end. */
  durationMs: number;
  distanceM: number;
}

export interface TrainingWindow {
  totals: Totals;
  /** How each total moved against the days before; null when training began inside this window, so there is nothing to compare with. */
  change: Totals | null;
  /** Set when training began inside the days compared with, so they hold less than a whole window: when that was. */
  shortSince: string | null;
  /** Work per muscle in the window. */
  work: Map<MuscleSlug, SideWork>;
}

const stat = (id: 'volume' | 'distance') => WORKOUT_STATS.find((s) => s.id === id)!;

function totalsOf(list: readonly Workout[], ctx: (w: Workout) => StatContext): Totals {
  const out: Totals = { workouts: list.length, volumeKg: 0, durationMs: 0, distanceM: 0 };
  for (const w of list) {
    out.volumeKg += stat('volume').compute(w, ctx(w));
    out.distanceM += stat('distance').compute(w, ctx(w));
    out.durationMs += Date.parse(w.endedAt!) - Date.parse(w.startedAt);
  }
  return out;
}

/** `workouts`: the finished ones since `comparedSince`. `firstStart`: when the first workout ever started. */
export function trainingWindow(workouts: readonly Workout[], { now, days, firstStart, ctx }: { now: number; days: WindowDays; firstStart: string | null; ctx: (w: Workout) => StatContext }): TrainingWindow {
  const since = now - days * DAY_MS;
  const at = (w: Workout) => Date.parse(w.startedAt);
  const inside = workouts.filter((w) => at(w) >= since);
  const totals = totalsOf(inside, ctx);
  const before = totalsOf(workouts.filter((w) => at(w) >= comparedSince(now, days) && at(w) < since), ctx);
  const work = new Map<MuscleSlug, SideWork>();
  for (const w of inside) for (const [slug, v] of stimulusByMuscle(muscleStimulus(w, ctx(w)))) work.set(slug, addWork(work.get(slug), v));
  const comparable = firstStart !== null && Date.parse(firstStart) < since;
  const change = comparable
    ? {
        workouts: totals.workouts - before.workouts,
        volumeKg: totals.volumeKg - before.volumeKg,
        durationMs: totals.durationMs - before.durationMs,
        distanceM: totals.distanceM - before.distanceM,
      }
    : null;
  const shortSince = change && Date.parse(firstStart!) > comparedSince(now, days) ? firstStart : null;
  return { totals, change, shortSince, work };
}

/** "+2", "−1,240 kg": how a total moved, by the text its size has. Null when it reads the same as nothing. */
export function moved(change: number, text: (size: number) => string): { text: string; up: boolean } | null {
  const size = text(Math.abs(change));
  if (size === text(0)) return null;
  return { text: `${change > 0 ? '+' : '−'}${size}`, up: change > 0 };
}
