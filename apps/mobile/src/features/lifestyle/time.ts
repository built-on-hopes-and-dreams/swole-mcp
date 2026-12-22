/**
 * Clock times typed as HH:MM (ADR 0055 departure 8: the kit has no clock picker), one rule for every
 * lifestyle form: meal slots, entry and stack times, weigh-ins, sleep.
 */
import { isoAtOffset, offsetOf } from '@swole/shared';

/** A 24-hour clock time, "07:30". */
export const CLOCK_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** The local clock time of an instant written with its offset ("2026-12-19T07:30:00.000+05:30" → "07:30"). */
export const clockOf = (at: string) => at.slice(11, 16);

/**
 * An instant on a day at a typed clock time (lifestyle 2.3: a dated write keeps its own offset).
 * Changing a saved entry's time keeps the offset it was written at (pass its `at`), so a past
 * weigh-in moves by the typed difference only, wherever the phone is now; a new one takes the phone's
 * zone offset at that day and time, so each time of a night across a clock change gets its own.
 */
export function atTime(day: string, hhmm: string, keep?: string | null): string {
  const [y, m, d] = day.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  if (keep) {
    const off = offsetOf(keep);
    return isoAtOffset(new Date(Date.UTC(y!, m! - 1, d!, h!, mi!) - off * 60_000).toISOString(), off);
  }
  const local = new Date(y!, m! - 1, d!, h!, mi!);
  return isoAtOffset(local.toISOString(), 0 - local.getTimezoneOffset() || 0);
}

/** Minutes after midnight as "HH:MM" (rounded to the minute, wrapped into one day). */
export function clockText(min: number): string {
  const m = (((Math.round(min) % 1440) + 1440) % 1440);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
