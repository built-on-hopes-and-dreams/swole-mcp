/**
 * A measured height, once it stands. Android rounds a view's edges to whole pixels from where it stands on the screen, so a sheet as tall as
 * its content moves its content by a hair and gets back a height a pixel off; followed, that moves it again, and the two never come to
 * rest (seen with a workout running: a whole layout ten times a second). Less than 1 dp of difference is that rounding, not a new height.
 */
export const settled = (was: number | null, now: number): number => (was !== null && Math.abs(now - was) < 1 ? was : now);
