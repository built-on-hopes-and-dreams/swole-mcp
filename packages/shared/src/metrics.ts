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
}

export const METRICS = [
  { id: 'load', label: 'Weight', quantity: 'load', better: 'higher', loadRole: 'external' },
  { id: 'added_load', label: 'Added weight', quantity: 'load', better: 'higher', loadRole: 'added' },
  { id: 'assistance', label: 'Assistance', quantity: 'load', better: 'lower', loadRole: 'assisting' },
  { id: 'reps', label: 'Reps', quantity: 'count', better: 'higher' },
  { id: 'duration', label: 'Time', quantity: 'duration', better: 'higher' },
  { id: 'rest', label: 'Rest', quantity: 'duration', better: 'lower' },
  { id: 'distance', label: 'Distance', quantity: 'distance', better: 'higher' },
  { id: 'pace', label: 'Pace', quantity: 'pace', better: 'lower' },
  { id: 'body_mass', label: 'Body weight', quantity: 'body_mass', better: 'higher', loadRole: 'bodyweight' },
  { id: 'speed', label: 'Speed', quantity: 'speed', better: 'higher' },
  { id: 'calories', label: 'Calories', quantity: 'energy', better: 'higher' },
  { id: 'level', label: 'Level', quantity: 'count', better: 'higher' },
  { id: 'height', label: 'Height', quantity: 'body_length', better: 'higher' },
] as const satisfies readonly MetricDefinition[];

export type MetricId = (typeof METRICS)[number]['id'];
export const metric = (id: MetricId): MetricDefinition => METRICS.find((m) => m.id === id)!;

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
