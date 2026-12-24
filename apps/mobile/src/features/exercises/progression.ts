import {
  CLIMB_METRICS,
  addedExercise,
  exerciseOwner,
  formatSI,
  loadMetricOf,
  metric,
  pastSessions,
  progressionProblem,
  progressionSchema,
  readNow,
  suggestedProgression,
  targetsFor,
  toLibraryEntry,
  type ClimbMetric,
  type Exercise,
  type PastSession,
  type Progression,
  type ProgressionSet,
  type ResolvedUnits,
  type Targets,
  type UnitId,
} from '@swole/shared';
import type { Engine } from '../../data/engine';
import { formatDuration } from '../../ui/duration/format';
import { unitFor } from '../workout/format';

/**
 * The progression rule screen's own logic (ADR 0069): a rule in the user's words, the form it is edited
 * in, and what it would set up next time, worked out from their real history. Pure but for the reads.
 */
type Ex = Pick<Exercise, 'id' | 'name' | 'metrics' | 'setTypes' | 'defaults'>;

/**
 * How it moves on. range: up to a top, then heavier (or, with no weight, that's it). weight: the same
 * number every time, heavier each time it is reached. more: always a little more.
 */
export type ProgressionStyle = 'range' | 'weight' | 'more';
export const styleOf = (r: Pick<Progression, 'from' | 'to' | 'loadStepKg'>): ProgressionStyle => (r.to === null ? 'more' : r.to === r.from && r.loadStepKg !== null ? 'weight' : 'range');

/** The form: every number may be empty while it is typed. */
export interface RuleForm {
  style: ProgressionStyle;
  climb: ClimbMetric;
  from: number | null;
  to: number | null;
  step: number | null;
  loadStepKg: number | null;
  lighter: boolean;
  missLimit: number | null;
  deloadPercent: number | null;
  sets: ProgressionSet[];
}

export const climbsOf = (e: Pick<Ex, 'metrics'>): ClimbMetric[] => CLIMB_METRICS.filter((m) => e.metrics.includes(m));

export const formOf = (r: Progression): RuleForm => ({
  style: styleOf(r),
  climb: r.climb,
  from: r.from,
  to: r.to,
  step: r.step,
  loadStepKg: r.loadStepKg,
  lighter: r.missLimit !== null,
  missLimit: r.missLimit ?? 3,
  deloadPercent: r.deloadPercent ?? 10,
  sets: r.sets,
});

/** The form a new rule begins with: a sensible one for what the exercise records; null when nothing it records can go up. */
export function firstForm(e: Ex, units: ResolvedUnits, display: Partial<Record<string, UnitId>> = {}): RuleForm | null {
  // The weight goes up by a plate of the unit this exercise is loaded in, which may not be the user's usual one.
  const load = loadMetricOf(e.metrics);
  const r = suggestedProgression(e, load !== null && unitFor(load, { display }, units) === 'lb');
  return r && formOf(r);
}

/** The form with another way of moving on, or another thing climbing: its numbers start over where the old ones make no sense. */
export function restyled(f: RuleForm, style: ProgressionStyle, e: Ex, units: ResolvedUnits, display: Partial<Record<string, UnitId>> = {}): RuleForm {
  const usual = firstForm({ ...e, metrics: e.metrics.filter((m) => !(CLIMB_METRICS as readonly string[]).includes(m) || m === f.climb) }, units, display)!;
  const weighted = loadMetricOf(e.metrics) !== null;
  const from = f.from ?? usual.from;
  return {
    ...f,
    style,
    from,
    to: style === 'more' ? null : style === 'weight' ? from : f.to !== null && f.to > from! ? f.to : from! + (usual.to !== null ? usual.to - usual.from! : 4 * usual.step!),
    loadStepKg: style === 'more' || !weighted ? null : (f.loadStepKg ?? usual.loadStepKg),
    step: f.step ?? usual.step,
  };
}

/** The rule a form makes, or what is still wrong, by field ("sets.2.climb" for a set's). */
export function ruleOf(f: RuleForm, e: Ex): { rule: Progression; errors: null } | { rule: null; errors: Record<string, string> } {
  const raw = {
    climb: f.climb,
    from: f.from,
    to: f.style === 'more' ? null : f.style === 'weight' ? f.from : f.to,
    step: f.style === 'weight' ? 1 : f.step,
    loadStepKg: f.style === 'more' ? null : f.loadStepKg,
    missLimit: f.lighter ? f.missLimit : null,
    deloadPercent: f.lighter ? f.deloadPercent : null,
    sets: f.sets,
  };
  const errors: Record<string, string> = {};
  if (f.from === null) errors.from = 'Fill this in';
  if (f.style === 'range' && f.to === null) errors.to = 'Fill this in';
  if (f.style !== 'weight' && f.step === null) errors.step = 'Fill this in';
  if (f.style === 'weight' && f.loadStepKg === null) errors.loadStepKg = 'Fill this in';
  if (f.lighter && f.missLimit === null) errors.missLimit = 'Fill this in';
  if (f.lighter && f.deloadPercent === null) errors.deloadPercent = 'Fill this in';
  if (Object.keys(errors).length) return { rule: null, errors };
  const r = progressionSchema.safeParse(raw);
  if (!r.success) {
    for (const i of r.error.issues) errors[i.path.join('.')] ??= i.message;
    return { rule: null, errors };
  }
  const problem = progressionProblem(r.data, e);
  return problem ? { rule: null, errors: { [problem.path.join('.')]: problem.message } } : { rule: r.data, errors: null };
}

/** A number of what climbs, as it is read: "8 reps", "1:30", "40 m". */
export function climbText(climb: ClimbMetric, v: number, e: Pick<Ex, 'metrics'>, units: ResolvedUnits, display: Partial<Record<string, UnitId>> = {}): string {
  if (climb === 'duration') return formatDuration(v);
  const unit = unitFor(climb, { display }, units);
  if (unit) return formatSI(unit, v);
  const word = metric(climb).label.toLowerCase();
  return climb === 'reps' ? `${v} ${v === 1 ? 'rep' : 'reps'}` : `${word} ${v}`;
}

const weightText = (kg: number, units: ResolvedUnits, unit?: UnitId) => formatSI(unit ?? units.load, kg);

/** A rule in one line: "8 reps to 12 reps, then +2.5 kg". */
export function ruleLine(r: Progression, e: Pick<Ex, 'metrics'>, units: ResolvedUnits, display: Partial<Record<string, UnitId>> = {}): string {
  const n = (v: number) => climbText(r.climb, v, e, units, display);
  const load = loadMetricOf(e.metrics);
  const heavier = r.loadStepKg === null ? null : `${load === 'assistance' ? '−' : '+'}${weightText(r.loadStepKg, units, load ? display[load] : undefined)}`;
  if (r.to === null) return `Always ${n(r.step)} more, from ${n(r.from)}`;
  if (heavier && r.to === r.from) return `${n(r.from)}, ${heavier} every time`;
  const range = `${r.climb === 'reps' ? r.from : n(r.from)} to ${n(r.to)}`;
  return heavier ? `${range}, then ${heavier}` : range;
}

/** The rule said out loud, a sentence to each thing it does. */
export function ruleSentences(r: Progression, e: Pick<Ex, 'metrics'>, units: ResolvedUnits, display: Partial<Record<string, UnitId>> = {}): string[] {
  const n = (v: number) => climbText(r.climb, v, e, units, display);
  const load = loadMetricOf(e.metrics);
  const by = r.loadStepKg === null ? '' : weightText(r.loadStepKg, units, load ? display[load] : undefined);
  const up = load === 'assistance' ? `the help goes down by ${by}` : `the weight goes up by ${by}`;
  const out: string[] = [];
  if (r.to === null) out.push(`Each set aims for ${n(r.step)} more than you did last time, starting at ${n(r.from)}.`);
  else if (r.loadStepKg !== null && r.to === r.from) out.push(`Every set aims for ${n(r.from)}. Once you get it on every set, ${up} next time.`);
  else {
    out.push(`Each set aims for ${n(r.step)} more than last time, from ${n(r.from)} up to ${n(r.to)}.`);
    out.push(r.loadStepKg !== null ? `When every set reaches ${n(r.to)}, ${up} and you start again at ${n(r.from)}.` : `When every set reaches ${n(r.to)}, it stays there.`);
  }
  if (r.missLimit !== null) out.push(`Fall short of ${n(r.from)} ${r.missLimit === 1 ? 'once' : `${r.missLimit} workouts in a row`} at one weight and it goes ${r.deloadPercent}% ${load === 'assistance' ? 'easier' : 'lighter'}.`);
  return out;
}

/** What a workout started now would have for the exercise by this rule, and the workout it looks back at. */
export function previewRule(engine: Engine, exerciseId: string, rule: Progression): { targets: Targets; last: PastSession | null } | null {
  const row = engine.aggregate('exercise', { id: exerciseId }, exerciseOwner(exerciseId));
  if (!row) return null;
  const a = addedExercise(toLibraryEntry(row, engine.aggregate('exercise_preference', { exercise_id: exerciseId })), exerciseId);
  const usual = Array.from({ length: a.setCount }, () => ({ type: 'main' as const, values: a.defaults, restSec: a.restSec }));
  const history = readNow(pastSessions(exerciseId, { startedAt: engine.now().toISOString(), metrics: a.metrics }), (q) => engine.read(q.table, q.where, q.order, q.limit));
  return { targets: targetsFor(rule, usual, a.metrics, history), last: history.find((s) => s.sets.length > 0) ?? null };
}
