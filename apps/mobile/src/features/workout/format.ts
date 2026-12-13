import { formatDuration } from '../../ui/duration/format';
import {
  QUANTITIES,
  UNITS,
  WORKOUT_STATS,
  formatSI,
  fromSI,
  metric,
  type MetricId,
  type ResolvedUnits,
  type StatContext,
  type UnitId,
  type Workout,
  type WorkoutExercise,
} from '@swole/shared';
import { formatElapsed } from '../../lib/useNow';

/** Unit a metric column shows in: the exercise's own choice, else the user's preference. null = plain count. */
export function unitFor(m: MetricId, e: Pick<WorkoutExercise, 'display'>, units: ResolvedUnits): UnitId | null {
  const q = metric(m).quantity;
  if (q === 'count') return null;
  return ((e.display[m] as UnitId | undefined) ?? units[q]) as UnitId;
}

/** Units a column can switch between (empty for counts and single-unit quantities). */
export function unitChoices(m: MetricId): readonly UnitId[] {
  const q = metric(m).quantity;
  if (q === 'count') return [];
  return QUANTITIES.find((x) => x.id === q)?.units ?? [];
}

/** Column header: "KG", "REPS", "TIME". */
export function columnLabel(m: MetricId, unit: UnitId | null): string {
  if (unit == null) return metric(m).label;
  if (unit === 'clock') return metric(m).label;
  return `${UNITS[unit].symbol}${m === 'added_load' ? ' +' : m === 'assistance' ? ' −' : ''}`;
}

/** Big numbers: 12 450 kg, 1.2 t is not a thing people say in gyms, so no unit scaling. */
export function formatStat(quantity: 'count' | 'load' | 'duration', value: number, units: ResolvedUnits): string {
  if (quantity === 'count') return value.toLocaleString('en');
  if (quantity === 'duration') return formatSI('clock', value);
  const unit = units.load;
  return `${Math.round(fromSI(unit, value)).toLocaleString('en')} ${UNITS[unit].symbol}`;
}

export function workoutStats(w: Pick<Workout, 'exercises'>, ctx: StatContext, units: ResolvedUnits) {
  return Object.fromEntries(
    WORKOUT_STATS.map((s) => {
      const v = s.compute(w, ctx);
      return [s.id, { label: s.label, value: v, text: formatStat(s.quantity, v, units) }];
    }),
  ) as Record<(typeof WORKOUT_STATS)[number]['id'], { label: string; value: number; text: string }>;
}

export const durationOf = (w: Pick<Workout, 'startedAt' | 'endedAt'>, now = Date.now()) =>
  formatElapsed((w.endedAt ? Date.parse(w.endedAt) : now) - Date.parse(w.startedAt));

export function setCountLine(e: { sets: readonly { values: Partial<Record<MetricId, number>> }[]; metrics: readonly MetricId[] }, units: ResolvedUnits): string {
  const first = e.sets[0];
  if (!first) return 'No sets';
  const parts = e.metrics
    .map((m) => {
      const v = first.values[m];
      if (v == null) return null;
      const u = unitFor(m, { display: {} }, units);
      return u == null ? `${v} ${metric(m).label.toLowerCase()}` : formatSI(u, v);
    })
    .filter(Boolean);
  return `${e.sets.length} × ${parts.join(' · ')}`;
}

/** Quick picks under the rest wheels, seconds. Any other value is one wheel-turn away. */
export const REST_PRESETS = [30, 60, 90, 120, 180, 300] as const;
/** Longest rest the wheels offer. */
export const REST_MAX_SEC = 15 * 60;
export const DEFAULT_REST_SEC = 90;

export const formatRest = (sec: number | null) => (sec == null || sec === 0 ? 'Off' : formatDuration(sec));
