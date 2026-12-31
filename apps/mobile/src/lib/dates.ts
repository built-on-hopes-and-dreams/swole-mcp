/**
 * The one way this app writes a date: the day before its month, the month in letters, a year only when it isn't this
 * one. A screen never formats a date itself (checked by ui/look.test.ts), so the same day never reads two ways.
 * `when`: a moment, or a day as it is stored ("2026-12-31"), which is that day wherever the phone is.
 */
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type When = string | Date;
const at = (when: When) => new Date(typeof when === 'string' && when.length === 10 ? `${when}T12:00:00` : when);

/** "31 Dec 2026": for a date that is kept (a release, a consent, a range of old data). */
export function yearDate(when: When): string {
  const d = at(when);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** "31 Dec", or "31 Dec 2025". */
export function shortDate(when: When, now = new Date()): string {
  const d = at(when);
  return d.getFullYear() === now.getFullYear() ? `${d.getDate()} ${MONTHS[d.getMonth()]}` : yearDate(d);
}

/** "Thu, 31 Dec", or "Wed, 31 Dec 2025". */
export const dayDate = (when: When, now = new Date()) => `${WEEKDAYS[at(when).getDay()]}, ${shortDate(when, now)}`;
