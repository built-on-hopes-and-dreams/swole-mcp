import { seriesKey } from './format';

export type Series = { siteId: string; side: 'none' | 'left' | 'right'; pose: 'none' | 'relaxed' | 'flexed' };

/**
 * The rows a round of measurements shows (B-2): the tracked sites in the user's order; with "both
 * sides" on, each sided site also shows its other side, next to it.
 */
export function roundSeries(tracked: readonly Series[], bothSides: boolean): Series[] {
  const out: Series[] = [];
  const add = (s: Series) => {
    if (!out.some((o) => seriesKey(o) === seriesKey(s))) out.push(s);
  };
  for (const s of tracked) {
    add(s);
    if (bothSides && s.side !== 'none') add({ ...s, side: s.side === 'left' ? 'right' : 'left' });
  }
  return out;
}

/** Whether a tracked list already holds both sides of some sided site (the toggle's first state). */
export const tracksBothSides = (tracked: readonly Series[]) => tracked.some((s) => s.side !== 'none' && tracked.some((o) => o.siteId === s.siteId && o.pose === s.pose && o.side !== s.side));
