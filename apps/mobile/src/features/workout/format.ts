import {
  QUANTITIES,
  UNITS,
  WORKOUT_STATS,
  formatSI,
  fromSI,
  headlineStat,
  metric,
  setCount,
  type MetricId,
  type ResolvedUnits,
  type SetTypeId,
  type StatContext,
  type Timer,
  type UnitId,
  type Workout,
  type WorkoutExercise,
  workoutLengthMs,
} from '@swole/shared';
import { formatElapsed, formatLength } from '../../lib/elapsed';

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

/** Column header: "kg", "Reps", "Time", "Added kg", "Assist kg". Short: up to four share a row. */
export function columnLabel(m: MetricId, unit: UnitId | null): string {
  if (unit == null || unit === 'clock') return metric(m).label;
  const sym = UNITS[unit].symbol;
  return m === 'added_load' ? `Added ${sym}` : m === 'assistance' ? `Assist ${sym}` : sym;
}

/** What a column is, in words, for the keypad title and screen readers: "Added weight, kg". */
export function columnTitle(m: MetricId, unit: UnitId | null): string {
  const name = metric(m).label;
  if (unit == null || unit === 'clock') return name;
  return `${name}, ${UNITS[unit].symbol}`;
}

/** Big numbers: 12 450 kg, 1.2 t is not a thing people say in gyms, so no unit scaling. */
export function formatStat(quantity: 'count' | 'load' | 'duration' | 'distance', value: number, units: ResolvedUnits): string {
  if (quantity === 'count') return value.toLocaleString('en');
  if (quantity === 'duration') return formatSI('clock', value);
  if (quantity === 'distance') return formatSI(units.distance, value);
  const unit = units.load;
  return `${Math.round(fromSI(unit, value)).toLocaleString('en')} ${UNITS[unit].symbol}`;
}

/** What a finished workout's figures are worked out with: a workout with no body weight of its own takes the latest. The one rule for its card, Home and Progress. */
export const statContextOf =
  (basis: Omit<StatContext, 'bodyMassKg'>, latestKg: number | null) =>
  (w: Pick<Workout, 'bodyMassKg'>): StatContext => ({ ...basis, bodyMassKg: w.bodyMassKg ?? latestKg });

export function workoutStats(w: Pick<Workout, 'exercises'>, ctx: StatContext, units: ResolvedUnits) {
  return Object.fromEntries(
    WORKOUT_STATS.map((s) => {
      const v = s.compute(w, ctx);
      return [s.id, { label: s.label, value: v, text: formatStat(s.quantity, v, units) }];
    }),
  ) as Record<(typeof WORKOUT_STATS)[number]['id'], { label: string; value: number; text: string }>;
}

export type WorkoutStatsView = ReturnType<typeof workoutStats>;

/** The one number a workout is about: volume, else distance, else time, reps, sets (a sled push is distance). */
export function headlineOf(stats: WorkoutStatsView) {
  const id = headlineStat(Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, v.value])) as Parameters<typeof headlineStat>[0]);
  return { id, ...stats[id], label: HEADLINE_LABEL[id] };
}
const HEADLINE_LABEL = { volume: 'Total volume', distance: 'Distance', time: 'Time under work', reps: 'Reps', sets: 'Sets' } as const;

/** The stats beside the headline, only those with something in them (no "0 reps" for a sled push). */
export function supportingStats(stats: WorkoutStatsView, max = 3) {
  const head = headlineOf(stats).id;
  return (['sets', 'reps', 'distance', 'time', 'volume', 'exercises'] as const)
    .filter((id) => id !== head && stats[id].value > 0)
    .slice(0, max)
    .map((id) => ({ id, label: stats[id].label, value: stats[id].text }));
}

export const durationOf = (w: Pick<Workout, 'startedAt' | 'endedAt'>, now = Date.now()) =>
  formatElapsed(workoutLengthMs(w, now));

/** A finished workout's length in words ("1 h 31 min"), for lists and headers beside a date. */
export const lengthOf = (w: Pick<Workout, 'startedAt' | 'endedAt'>, now = Date.now()) =>
  formatLength(workoutLengthMs(w, now));

/** "4 sets": left and right are one, done one side at a time. */
export const setsLabel = (sets: readonly { type: SetTypeId }[]) => {
  const n = setCount(sets);
  return `${n} ${n === 1 ? 'set' : 'sets'}`;
};

/** A set's values in the exercise's units: "60 kg × 8 reps". Empty without any. */
export const setValuesLine = (e: Pick<WorkoutExercise, 'metrics' | 'display'>, values: Partial<Record<MetricId, number>>, units: ResolvedUnits) =>
  e.metrics
    .flatMap((m) => {
      const v = values[m];
      if (v == null) return [];
      const u = unitFor(m, e, units);
      return [u == null ? `${v} ${metric(m).label.toLowerCase()}` : formatSI(u, v, true)];
    })
    .join(' × ');

/** What an exercise's sets ask for, each value from its least to its most: "60 kg × 8 reps", "40–60 kg × 8–12 reps". Warm-ups and cool-downs are left out unless there is nothing else. */
export function setsLine(e: Pick<WorkoutExercise, 'metrics' | 'display' | 'sets'>, units: ResolvedUnits): string {
  const main = e.sets.filter((s) => s.type !== 'warmup' && s.type !== 'cooldown');
  const sets = main.length ? main : e.sets;
  return e.metrics
    .flatMap((m) => {
      const all = sets.flatMap((s) => s.values[m] ?? []);
      if (!all.length) return [];
      const [least, most] = [Math.min(...all), Math.max(...all)];
      const u = unitFor(m, e, units);
      const unit = u == null ? metric(m).label.toLowerCase() : UNITS[u].symbol;
      const text = (v: number) => (u == null ? `${v} ${unit}` : formatSI(u, v, true));
      const [low, high] = [text(least), text(most)];
      return [low === high ? high : `${low.endsWith(` ${unit}`) ? low.slice(0, -unit.length - 1) : low}–${high}`];
    })
    .join(' × ');
}

/** Longest rest the wheels offer. */
export { REST_MAX_SEC } from '@swole/shared';
export const DEFAULT_REST_SEC = 90;

/** Minutes and seconds with no hours ("60:00" for an hour), so a rest or its countdown fits the set column. */
export function formatRestClock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
/** A saved rest: "Off" for none, otherwise the rest clock. */
export const formatRest = (sec: number | null) => (sec == null || sec === 0 ? 'Off' : formatRestClock(sec));

/** What a timer does (ADR 0071), in one line: "Stopwatch · goal 1:00 · every 15 s · 1 checkpoint". */
export function timerLine(t: Pick<Timer, 'direction' | 'durationSec' | 'everySec' | 'checkpoints'>): string {
  const length = t.durationSec === null ? null : formatRestClock(t.durationSec);
  const n = t.checkpoints.length;
  return [
    [t.direction === 'up' ? 'Stopwatch' : 'Timer', length ? `goal ${length}` : null].filter(Boolean).join(' · '),
    t.everySec ? `every ${t.everySec % 60 === 0 ? `${t.everySec / 60} min` : `${t.everySec} s`}` : null,
    n ? `${n} ${n === 1 ? 'checkpoint' : 'checkpoints'}` : null,
  ].filter(Boolean).join(' · ');
}
