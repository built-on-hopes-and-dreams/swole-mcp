/** Instants written with the offset they happened at (lifestyle 2.3): rows store UTC plus whole minutes. */

/**
 * The one stored and wire form of an instant (every `timestamptz` column, ADR 0047): ISO 8601 UTC
 * with milliseconds. The API sends rows in it, the phone's mirror stores and binds it, so text in this
 * form orders and compares as time, as Postgres does; the offset an instant happened at lives in its
 * row's `utc_offset_min`. An instant that isn't one throws.
 */
export const canonicalInstant = (v: string): string => new Date(v).toISOString();

/** Two instants in time order, whatever offset each is written at (a sort comparator; 0 = the same instant). */
export const compareInstants = (a: string, b: string): number => Date.parse(a) - Date.parse(b);

/** The whole-minute UTC offset an ISO time was written with (Z = 0). */
export function offsetOf(iso: string): number {
  const m = /([+-])(\d{2}):?(\d{2})$/.exec(iso);
  if (!m || iso.endsWith('Z')) return 0;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

/** An instant written at an offset: `2026-12-19T10:00:00.000+05:30`. */
export function isoAtOffset(instant: string, offsetMin: number): string {
  const ms = Date.parse(instant);
  if (offsetMin === 0) return new Date(ms).toISOString();
  const local = new Date(ms + offsetMin * 60_000).toISOString().slice(0, -1);
  const a = Math.abs(offsetMin);
  return `${local}${offsetMin < 0 ? '-' : '+'}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
}


/**
 * A clock reading written at that clock's own UTC offset (the phone's local time): the `at` of a
 * dated write and a workout's `startedAt`, so the command, and the server's re-run of it, know the
 * local day and time where it happened (lifestyle 2.3). A mutation's issuedAt is the instant only.
 */
export function localIsoTime(d: Date): string {
  return isoAtOffset(d.toISOString(), 0 - d.getTimezoneOffset() || 0);
}

/** The civil date of a clock reading at that clock's own offset (the phone's local day): YYYY-MM-DD. */
export const deviceDay = (d: Date): string => localIsoTime(d).slice(0, 10);
