/**
 * Calendar days without a clock: "2026-12-14" in some time zone. Routines plan by these, so a
 * workout belongs to the day it was on where the user lives, not to a UTC instant.
 *
 * Day arithmetic is pure integer math on the proleptic Gregorian calendar (no Date objects with
 * a zone). Converting an instant to a day, or a day and a time to an instant, asks Intl for the
 * zone's offset, which Node and Hermes both answer from ICU.
 */
import { z } from 'zod';

/** "YYYY-MM-DD". Sorts and compares as a string. */
export type DateKey = string;

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

const DAY_MS = 86_400_000;

/** A real calendar day: rejects 2026-02-30. */
export const dateKeySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => keyOfDay(dayNumber(s)) === s, 'not a calendar day');

/** An IANA zone this runtime knows ("Asia/Kolkata"). */
export const timeZoneSchema = z.string().min(1).max(64).refine(isTimeZone, 'unknown time zone');

export function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Days since 1970-01-01. */
export function dayNumber(key: DateKey): number {
  const [y, m, d] = key.split('-').map(Number);
  return Math.round(Date.UTC(y!, m! - 1, d!) / DAY_MS);
}

export function keyOfDay(n: number): DateKey {
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

export function addDays(key: DateKey, n: number): DateKey {
  return keyOfDay(dayNumber(key) + n);
}

/** Whole days from `a` to `b` (b − a). */
export function daysBetween(a: DateKey, b: DateKey): number {
  return dayNumber(b) - dayNumber(a);
}

/** 1970-01-01 was a Thursday. */
export function weekdayOf(key: DateKey): Weekday {
  return WEEKDAYS[(((dayNumber(key) + 3) % 7) + 7) % 7]!;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function partsIn(epochMs: number, tz: string): { y: number; m: number; d: number; h: number; min: number; s: number } {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(tz, f);
  }
  const p: Record<string, number> = {};
  for (const x of f.formatToParts(new Date(epochMs))) if (x.type !== 'literal') p[x.type] = Number(x.value);
  // Some ICU versions say 24 for midnight even with h23.
  return { y: p.year!, m: p.month!, d: p.day!, h: p.hour! % 24, min: p.minute!, s: p.second! };
}

/** The day it is in `tz` at this instant. */
export function dateKeyAt(epochMs: number, tz: string): DateKey {
  const p = partsIn(epochMs, tz);
  return `${String(p.y).padStart(4, '0')}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

/** Local time minus UTC at this instant, in ms (+5:30 → 19 800 000). */
export function offsetAt(epochMs: number, tz: string): number {
  const p = partsIn(epochMs, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - Math.floor(epochMs / 1000) * 1000;
}

/**
 * The instant it is `minuteOfDay` minutes after midnight on `key` in `tz`. A time that a clock
 * change skips (02:30 when clocks jump from 02:00 to 03:00) lands an hour later, at 03:30; a time
 * that happens twice (clocks going back) takes the first.
 */
export function epochAt(key: DateKey, minuteOfDay: number, tz: string): number {
  const local = dayNumber(key) * DAY_MS + minuteOfDay * 60_000;
  const first = local - offsetAt(local, tz);
  const second = local - offsetAt(first, tz);
  if (first === second) return first;
  // Two candidates: keep the earliest whose local time is the one asked for; if neither (a gap), the later.
  const ok = [first, second].filter((t) => t + offsetAt(t, tz) === local).sort((a, b) => a - b);
  return ok[0] ?? Math.max(first, second);
}

/** "07:30" → 450. */
export function minuteOfDay(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}
