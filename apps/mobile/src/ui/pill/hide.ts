/**
 * When the tabs' pill goes away and comes back (ADR 0106): down the page it goes, up the page it comes. Runs on the UI thread, so it is
 * plain numbers in and out.
 */
export interface PillScroll {
  hidden: boolean;
  /** Where the page turned last: how far it has gone since says whether the finger means it. */
  turn: number;
}

/** Down this far before it goes, up this far before it comes back: a finger that only rests moves less. */
export const GOES_PX = 28;
export const COMES_PX = 10;
/** This close to a page's top it always stands there, and this close to its end it is always away: the end keeps no room for it. */
export const TOP_PX = 8;
/** A page that moves less than this has nothing to make room for. */
export const LEAST_PX = 96;

/** `y`: how far the page is scrolled; `end`: how far it can be. A page pulled past its ends (a bounce) counts as standing at them. */
export function scrolled(was: PillScroll, y: number, end: number): PillScroll {
  'worklet';
  const at = Math.max(0, Math.min(y, end));
  if (end < LEAST_PX || at <= TOP_PX) return { hidden: false, turn: at };
  if (at >= end - TOP_PX) return { hidden: true, turn: at };
  if (was.hidden) {
    const turn = Math.max(was.turn, at);
    return turn - at >= COMES_PX ? { hidden: false, turn: at } : { hidden: true, turn };
  }
  const turn = Math.min(was.turn, at);
  return at - turn >= GOES_PX ? { hidden: true, turn: at } : { hidden: false, turn };
}
