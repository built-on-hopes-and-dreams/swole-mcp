/**
 * A day's kind and its end (lifestyle D-6, D-12, 2.3; build spec decision 13). The kind is known in
 * the morning and never jumps in the evening: it comes from the routine's plan for that date (or
 * rest), the user's switch, or a fasting mark, and is stored on `day_statuses` once the day is first
 * used. A day is fixed once it has ended at the offset stored with its first write; a fixed day's
 * kind and completeness no longer change, so last week's targets never move after the fact.
 */
import { DAY_MS } from '../lifestyle-constants.ts';
import type { DayKind } from './targets.ts';

/** The kind a day starts with: training when the routine plans a workout that day, else rest. */
export const plannedKind = (routinePlansWorkout: boolean): DayKind => (routinePlansWorkout ? 'training' : 'rest');

/** The instant a day ends at an offset: the next local midnight. */
export const dayEndsAt = (day: string, offsetMin: number): number => Date.parse(`${day}T00:00:00Z`) + DAY_MS - offsetMin * 60_000;

/** Fixed once the day ended at the offset of its first write (the command's own time decides). */
export const isDayFixed = (day: string, offsetMin: number, now: string): boolean => Date.parse(now) >= dayEndsAt(day, offsetMin);

/** The civil date of an instant at its own offset (2.3: the offset of the event decides its day). */
export function localDay(iso: string, offsetMin: number): string {
  return new Date(Date.parse(iso) + offsetMin * 60_000).toISOString().slice(0, 10);
}

/**
 * The kind shown for a day: the stored one if the day has a status; otherwise the planned kind,
 * turned into training by a finished workout only when the user chose "a workout makes it a
 * training day".
 */
export function effectiveKind(o: { stored: DayKind | null; routinePlansWorkout: boolean; workoutDone: boolean; workoutMakesTrainingDay: boolean }): DayKind {
  if (o.stored) return o.stored;
  if (o.workoutDone && o.workoutMakesTrainingDay) return 'training';
  return plannedKind(o.routinePlansWorkout);
}

/** A day counts toward expenditure when the user ticked it complete, or it is a fasting day (one rule, 2.6). */
export const countsAsComplete = (s: { kind: DayKind; complete: boolean } | null): boolean => !!s && (s.complete || s.kind === 'fasting');
