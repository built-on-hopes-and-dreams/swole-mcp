/**
 * Rolling a number's digits to a new one (ui/RollingFigure), as plain numbers. A column stands at a place that only grows; what it shows is
 * that place's last digit, so it always rolls the same way round.
 */

/** A digit's place counted from the right end, or null for what stands still (a unit, a comma, a space). */
export function columnsOf(text: string): { char: string; digit: number | null; key: string; order: number }[] {
  const chars = [...text];
  const digits = chars.filter((c) => c >= '0' && c <= '9').length;
  let seen = 0;
  return chars.map((char, i) => {
    if (char < '0' || char > '9') return { char, digit: null, key: `_${i}-${chars.length}`, order: 0 };
    const order = seen++;
    return { char, digit: Number(char), key: `d${digits - order}`, order };
  });
}

/** Where a column that stands (or is on its way) at `at` goes to show `digit`: once round and on to it. */
export const nextPlace = (at: number, digit: number) => {
  const round = Math.floor(at / 10) * 10 + 10 + digit;
  return round - at < 10 ? round + 10 : round;
};

/** A column takes this long, and each one lands this much after the one to its left; the last within half a second or so. */
const ROLL_MS = 360;
const STEP_MS = 40;
const LAST_MS = 200;
export const rollTime = (order: number) => ROLL_MS + Math.min(LAST_MS, order * STEP_MS);
