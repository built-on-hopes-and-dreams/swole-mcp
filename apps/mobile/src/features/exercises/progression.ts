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
 * The progression rule screen's own logic (ADR 0069): the names of its kinds, a rule in one line, the
 * form it is edited in, and what it would set up next time, worked out from their real history. Pure but for the reads.
 */
type Ex = Pick<Exercise, 'id' | 'name' | 'metrics' | 'setTypes' | 'defaults'>;

/**
 * The kinds of progression the screen offers, each one shape of the rule. double: up a range, then load.
 * linear: one target, load every time. open: up with no top. capped: up to a top, load never moves.
 */
export type ProgressionStyle = 'double' | 'linear' | 'open' | 'capped';
export const styleOf = (r: Pick<Progression, 'from' | 'to' | 'loadStepKg'>): ProgressionStyle => (r.to === null ? 'open' : r.loadStepKg === null ? 'capped' : r.to === r.from ? 'linear' : 'double');
/** The kinds an exercise can have: without a load, only what climbs can. */
export const stylesOf = (e: Pick<Ex, 'metrics'>): ProgressionStyle[] => (loadMetricOf(e.metrics) ? ['double', 'linear', 'open', 'capped'] : ['open', 'capped']);

/** What climbs, as part of a name: "Rep range", "Time increment". */
export const climbNoun = (climb: ClimbMetric): string => (climb === 'reps' ? 'Rep' : climb === 'calories' ? 'Calorie' : metric(climb).label);

/** What a kind of progression is called everywhere in the app. */
export const typeName = (style: ProgressionStyle, climb: ClimbMetric): string => ({ double: 'Double progression', linear: 'Linear progression', open: `${climbNoun(climb)} progression`, capped: 'Capped progression' })[style];

/** What moves in it, for the dropdown's right-hand side. */
export function typeMoves(style: ProgressionStyle, climb: ClimbMetric, e: Pick<Ex, 'metrics'>): string {
  const what = metric(climb).label;
  const load = loadMetricOf(e.metrics) === 'assistance' ? 'assist' : 'load';
  return style === 'double' ? `${what} + ${load}` : style === 'linear' ? `${load[0]!.toUpperCase()}${load.slice(1)}` : what;
}

/** What a kind of progression does, for the info sheet. */
export function typeAbout(style: ProgressionStyle, climb: ClimbMetric, e: Pick<Ex, 'metrics'>): string {
  const what = metric(climb).label;
  const verb = climb === 'reps' || climb === 'calories' ? 'go' : 'goes';
  const load = loadMetricOf(e.metrics) === 'assistance' ? 'assistance drops' : 'load goes up';
  return {
    double: `${what} ${verb} up within a range. Once every set reaches the max, the ${load} and ${what.toLowerCase()} ${verb} back to the min.`,
    linear: `The target stays fixed. Each time every set reaches it, the ${load}.`,
    open: `${what} ${verb} up by one increment over the last session, with no max${loadMetricOf(e.metrics) ? ' and no load increase' : ''}.`,
    capped: `${what} ${verb} up by one increment over the last session until the max, then ${climb === 'reps' || climb === 'calories' ? 'stay' : 'stays'} there.`,
  }[style];
}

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
  // A linear rule never uses its step, so it has none to bring to another kind.
  step: styleOf(r) === 'linear' ? null : r.step,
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
  const from = f.from ?? usual.from;
  return {
    ...f,
    style,
    from,
    to: style === 'open' ? null : style === 'linear' ? from : f.to !== null && f.to > from! ? f.to : from! + (usual.to !== null ? usual.to - usual.from! : 4 * usual.step!),
    loadStepKg: style === 'open' || style === 'capped' ? null : (f.loadStepKg ?? usual.loadStepKg),
    step: f.step ?? usual.step,
  };
}

/** A number still to fill in; anything else said at a field is a number that can't be. */
export const REQUIRED = 'Required';

/** The rule a form makes, or what is still wrong, by field ("sets.2.climb" for a set's). */
export function ruleOf(f: RuleForm, e: Ex): { rule: Progression; errors: null } | { rule: null; errors: Record<string, string> } {
  const raw = {
    climb: f.climb,
    from: f.from,
    to: f.style === 'open' ? null : f.style === 'linear' ? f.from : f.to,
    step: f.style === 'linear' ? 1 : f.step,
    loadStepKg: f.style === 'double' || f.style === 'linear' ? f.loadStepKg : null,
    missLimit: f.lighter ? f.missLimit : null,
    deloadPercent: f.lighter ? f.deloadPercent : null,
    sets: f.sets,
  };
  const errors: Record<string, string> = {};
  if (f.from === null) errors.from = REQUIRED;
  if ((f.style === 'double' || f.style === 'capped') && f.to === null) errors.to = REQUIRED;
  if (f.style !== 'linear' && f.step === null) errors.step = REQUIRED;
  if ((f.style === 'double' || f.style === 'linear') && f.loadStepKg === null) errors.loadStepKg = REQUIRED;
  if (f.lighter && f.missLimit === null) errors.missLimit = REQUIRED;
  if (f.lighter && f.deloadPercent === null) errors.deloadPercent = REQUIRED;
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
  if (unit) return formatSI(unit, v, true);
  const word = metric(climb).label.toLowerCase();
  return climb === 'reps' ? `${v} ${v === 1 ? 'rep' : 'reps'}` : `${word} ${v}`;
}

const weightText = (kg: number, units: ResolvedUnits, unit?: UnitId) => formatSI(unit ?? units.load, kg, true);

/** A rule's numbers in one line, beside its name: "8–12 reps, +2.5 kg". */
export function ruleLine(r: Progression, e: Pick<Ex, 'metrics'>, units: ResolvedUnits, display: Partial<Record<string, UnitId>> = {}): string {
  const n = (v: number) => climbText(r.climb, v, e, units, display);
  // A count's name is said once: "level 5–10, +1".
  const more = `+${r.climb === 'level' ? r.step : n(r.step)}`;
  const load = loadMetricOf(e.metrics);
  const heavier = r.loadStepKg === null ? null : `${load === 'assistance' ? '−' : '+'}${weightText(r.loadStepKg, units, load ? display[load] : undefined)}`;
  if (r.to === null) return `${n(r.from)}, ${more}`;
  if (heavier && r.to === r.from) return `${n(r.from)}, ${heavier}`;
  const range = r.to === r.from ? n(r.to) : r.climb === 'level' ? `${n(r.from)}–${r.to}` : `${r.climb === 'reps' ? r.from : n(r.from)}–${n(r.to)}`;
  return `${range}, ${heavier ?? more}`;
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
