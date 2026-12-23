/**
 * The session clock in the workout header (ADR 0065) has the room that back, the timer button and End
 * leave on their row, and shrinks to fit it. These two keep it whole on a 360-wide screen with a
 * ten-hour session, a rest running and large system text (headerClock.render.test.tsx works it out from the font).
 */
/** How small it may get, as a share of its size. */
export const CLOCK_MIN_SCALE = 0.45;
/** How far the row's text (clock, timer button) follows the phone's text size, so it fits the row both ways. */
export const HEADER_TEXT_MAX = 1.15;

/**
 * The timer button's text on that row. From an hour up, a length nobody rests for, it leaves out "Rest"
 * and a stopped stopwatch's thousandths, which would take the clock's room; the timer's sheet has them.
 */
export const timerButtonText = (prefix: string, text: string): string => (/^\d+:\d\d:/.test(text) ? text.replace(/\.\d+$/, '') : prefix + text);
