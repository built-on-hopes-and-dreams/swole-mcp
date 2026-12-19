/**
 * Metric definitions (ADR 0007): *what* a number means, on top of *which quantity* it is.
 *
 * Exercises declare the metrics they record per set; sets store `{ metric, valueSI }`; charts and
 * progression formulas read the definition to know how to interpret a value:
 *  - `added_load` and `assistance` are both `load` quantities in kg, but assistance (band/machine
 *    on an assisted pull-up) *reduces* the work: more assistance = easier, so progress means it
 *    goes DOWN.
 *  - `body_mass` counts toward bodyweight exercises (pull-up effective load = body + added − assist).
 * Add a metric here; never rename an id (they are persisted on sets).
 */
import type { QuantityId } from './units.ts';

export type MetricQuantity = QuantityId | 'count';

export interface MetricDefinition {
  id: string;
  label: string;
  quantity: MetricQuantity;
  /** Which direction is progress. */
  better: 'higher' | 'lower';
  /** How this value affects the load moved, for effective-load / volume math. */
  loadRole?: 'external' | 'added' | 'assisting' | 'bodyweight';
  /**
   * Data limits (owner's answer O6, ADR 0047): the largest value a set may hold, in SI, and whether
   * only whole numbers are allowed. Every value is finite and >= 0. `npm run db:checks` writes these
   * into the set tables' CHECK, which reaches the row codecs; `metricValueSchema` reads them too.
   */
  max?: number;
  integer?: boolean;
}

export const METRICS = [
  { id: 'load', label: 'Weight', quantity: 'load', better: 'higher', loadRole: 'external', max: 2000 },
  { id: 'added_load', label: 'Added weight', quantity: 'load', better: 'higher', loadRole: 'added', max: 2000 },
  { id: 'assistance', label: 'Assistance', quantity: 'load', better: 'lower', loadRole: 'assisting' },
  { id: 'reps', label: 'Reps', quantity: 'count', better: 'higher', max: 1000, integer: true },
  { id: 'duration', label: 'Time', quantity: 'duration', better: 'higher', max: 86_400 },
  { id: 'rest', label: 'Rest', quantity: 'duration', better: 'lower' },
  { id: 'distance', label: 'Distance', quantity: 'distance', better: 'higher', max: 1_000_000 },
  { id: 'pace', label: 'Pace', quantity: 'pace', better: 'lower' },
  { id: 'body_mass', label: 'Body weight', quantity: 'body_mass', better: 'higher', loadRole: 'bodyweight' },
  { id: 'speed', label: 'Speed', quantity: 'speed', better: 'higher' },
  { id: 'calories', label: 'Calories', quantity: 'energy', better: 'higher' },
  { id: 'level', label: 'Level', quantity: 'count', better: 'higher' },
  { id: 'height', label: 'Height', quantity: 'body_length', better: 'higher' },
] as const satisfies readonly MetricDefinition[];

export type MetricId = (typeof METRICS)[number]['id'];
export const metric = (id: MetricId): MetricDefinition => METRICS.find((m) => m.id === id)!;

/** Why a set value breaks its metric's limits, or null when it fits (finite, >= 0, under `max`, whole when `integer`). */
export function metricValueProblem(id: MetricId, v: number): string | null {
  const m = metric(id);
  if (!Number.isFinite(v)) return `${m.label} must be a number`;
  if (v < 0) return `${m.label} can't be negative`;
  if (m.max != null && v > m.max) return `${m.label} can be at most ${m.max}`;
  if (m.integer && !Number.isInteger(v)) return `${m.label} must be a whole number`;
  return null;
}

/**
 * Load actually moved in one rep, in kg. `bodyFraction` is how much of the body the exercise
 * lifts (≈1 for pull-ups/dips, ≈0.65 for push-ups, 0 for barbell lifts).
 * Returns null if a bodyweight exercise has no known body mass.
 */
export function effectiveLoadKg(
  values: Partial<Record<MetricId, number>>,
  opts: { bodyFraction: number; bodyMassKg: number | null },
): number | null {
  let total = 0;
  if (opts.bodyFraction > 0) {
    if (opts.bodyMassKg == null) return null;
    total += opts.bodyFraction * opts.bodyMassKg;
  }
  for (const m of METRICS) {
    const v = values[m.id];
    if (v == null || !('loadRole' in m)) continue;
    if (m.loadRole === 'external' || m.loadRole === 'added') total += v;
    else if (m.loadRole === 'assisting') total -= v;
  }
  return Math.max(0, total);
}
