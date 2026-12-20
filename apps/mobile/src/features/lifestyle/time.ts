/**
 * Clock times typed as HH:MM (ADR 0055 departure 8: the kit has no clock picker), one rule for every
 * lifestyle form: meal slots, entry and stack times, weigh-ins, sleep.
 */
import { localIsoTime } from '@swole/shared';

/** A 24-hour clock time, "07:30". */
export const CLOCK_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The local clock time of an instant written with its offset ("2026-12-19T07:30:00.000+05:30" → "07:30"). */
export const clockOf = (at: string) => at.slice(11, 16);

/** An instant on a day at a typed clock time, with the phone's offset now (lifestyle 2.3). */
export const atTime = (day: string, hhmm: string, now: Date) => `${day}T${hhmm}:00.000${localIsoTime(now).slice(23)}`;

/** Minutes after midnight as "HH:MM" (rounded to the minute, wrapped into one day). */
export function clockText(min: number): string {
  const m = (((Math.round(min) % 1440) + 1440) % 1440);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
