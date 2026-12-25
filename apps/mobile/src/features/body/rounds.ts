import { BODY_MEASUREMENTS, dayNumber, type MeasurementKindId } from '@swole/shared';
import type { Engine } from '../../data/engine';
import { seriesKey } from './format';

export type Series = { kind: MeasurementKindId; side: 'none' | 'left' | 'right'; pose: 'none' | 'relaxed' | 'flexed' };

/** What everyone measures: weight and height, whatever tape sites they track (ADR 0073). */
export const ESSENTIAL_SERIES: readonly Series[] = BODY_MEASUREMENTS.filter((m) => 'essential' in m).map((m) => ({ kind: m.id, side: 'none', pose: 'none' }));

/**
 * The rows a round of measurements shows (B-2): weight and height, then the tracked sites in the user's order; with "both
 * sides" on, each sided site also shows its other side, next to it.
 */
export function roundSeries(tracked: readonly Series[], bothSides: boolean): Series[] {
  const out: Series[] = [];
  const add = (s: Series) => {
    if (!out.some((o) => seriesKey(o) === seriesKey(s))) out.push(s);
  };
  for (const s of [...ESSENTIAL_SERIES, ...tracked]) {
    add(s);
    if (bothSides && s.side !== 'none') add({ ...s, side: s.side === 'left' ? 'right' : 'left' });
  }
  return out;
}

/** Whether a tracked list already holds both sides of some sided site (the toggle's first state). */
export const tracksBothSides = (tracked: readonly Series[]) => tracked.some((s) => s.side !== 'none' && tracked.some((o) => o.kind === s.kind && o.pose === s.pose && o.side !== s.side));

/** When the next round of measurements is due, from the cadence and the last round (lifestyle 2.10). */
export function measurementDue(cadenceDays: number | null, lastDay: string | null, today: string): string | null {
  if (!cadenceDays) return null;
  if (!lastDay) return 'No measurements yet: your first round is due.';
  const left = dayNumber(lastDay) + cadenceDays - dayNumber(today);
  return left > 1 ? `Next measurements in ${left} days` : left === 1 ? 'Next measurements tomorrow' : 'Measurements are due';
}

export interface Reading {
  id: string;
  at: string;
  value: number;
}

/** A series' latest reading up to a day and the one before it (what it moved from), newest first. */
export const latestReadings = (engine: Pick<Engine, 'read'>, s: Series, day: string): Reading[] =>
  engine
    .read('body_measurements', { kind_id: s.kind, side: s.side, pose: s.pose, day: { lte: day } }, [['at', 'desc'], ['id', 'desc']], 2)
    .map((r) => ({ id: String(r.id), at: String(r.at), value: Number(r.value) }));
