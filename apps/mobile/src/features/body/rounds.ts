import { dayNumber } from '@swole/shared';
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

/** When the next round of measurements is due, from the cadence and the last round (lifestyle 2.10). */
export function measurementDue(cadenceDays: number | null, lastDay: string | null, today: string): string | null {
  if (!cadenceDays) return null;
  if (!lastDay) return 'No measurements yet: your first round is due.';
  const left = dayNumber(lastDay) + cadenceDays - dayNumber(today);
  return left > 1 ? `Next measurements in ${left} days` : left === 1 ? 'Next measurements tomorrow' : 'Measurements are due';
}
