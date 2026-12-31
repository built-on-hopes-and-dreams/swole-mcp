/**
 * A workout as every screen, stat and command reads it: the `workout` aggregate (db/aggregates.ts)
 * built from the rows of `workouts` and its child tables (ADR 0047). Nothing about *what* a set
 * records is hard-coded: a set is `{ values: { metricId: SI } }` and every exercise declares its
 * metric columns. Reps, weight, time, distance are all metrics (ADR 0007); summaries are computed
 * by `WORKOUT_STATS`, which read metric definitions.
 */
import { z } from 'zod';
import { METRICS, effectiveLoadKg, metricValueProblem, type MetricId } from './metrics.ts';
import type { MuscleShare } from './muscles/types.ts';
import { leavesOfShareSlug, muscleSlugLabel, topLevelGroupIdOf, type MuscleSlug } from './muscles/slugs.ts';
import { setCount, setTypeIdSchema, type CountedSets, type SetTypeId } from './set-types.ts';
import { NO_WORK, addWork, totalWork, type SideWork } from './muscles/sides.ts';
import { scheduledRefSchema } from './routines.ts';
import { rangeOf, textInput } from './db/limits.ts';
import { PROGRESSION_STEPS } from './progression.ts';

/** Friends one workout can tag as trained together (S11); SOCIAL_LIMITS.companionsMax. */
export const COMPANIONS_MAX = 10;

export const METRIC_IDS = METRICS.map((m) => m.id) as [MetricId, ...MetricId[]];
export const metricIdSchema = z.enum(METRIC_IDS);

const id = z.uuid();
const isoTime = z.iso.datetime({ offset: true });

/** Metric → SI value. A metric that is declared on the exercise but missing here is "not entered". */
export const setValuesSchema = z.partialRecord(metricIdSchema, z.number().finite());

/**
 * Set values as a writer sends them: every value within its metric's limits (METRICS: finite, >= 0,
 * under `max`, whole where `integer`), the same limits the database checks (one source, ADR 0047).
 */
export const setValuesInputSchema = setValuesSchema.superRefine((values, ctx) => {
  for (const [m, v] of Object.entries(values) as [MetricId, number][]) {
    const problem = metricValueProblem(m, v);
    if (problem) ctx.addIssue({ code: 'custom', path: [m], message: problem });
  }
});

/** Exercises in one plan (a template or a workout) and sets in one exercise: more is a runaway loop, not a session. */
export const PLAN_EXERCISES_MAX = 40;
export const PLAN_SETS_MAX = 50;

/** The longest a workout may last (owner's answer O6): its end is at most this long after its start. */
export const WORKOUT_MAX_MS = 24 * 60 * 60 * 1000;
/** The same, in hours, for the words agents and the phone read. */
export const WORKOUT_MAX_HOURS = WORKOUT_MAX_MS / 3_600_000;
export type SetValues = z.infer<typeof setValuesSchema>;

/** Longest rest after a set: a set's own rest, an exercise's saved rest and the rest dials (the rest_s CHECK, 60 minutes). */
export const REST_MAX_SEC = rangeOf('template_sets', 'rest_s').max;

/** Rest after a set, in seconds; null = no rest planned. */
const restSec = z.number().int().min(0).max(REST_MAX_SEC).nullable().default(null);

export const workoutSetSchema = z.object({
  id,
  /** One of the exercise's `setTypes` (set-types.ts). */
  type: setTypeIdSchema.default('main'),
  values: setValuesSchema,
  restSec,
  note: textInput('workout_sets', 'note').default(''),
  /** Completed at; null = not done yet. A done set is locked in the UI. Always within its workout. */
  doneAt: isoTime.nullable(),
  /** The planned set of the template it came from (replaces ADR 0023's id reuse); null when none. */
  templateSetId: id.nullable().default(null),
  /** Its place among all the sets of its superset (a fractional position); null outside one (ADR 0070). */
  turn: z.string().regex(/^[0-9A-Za-z]+$/).nullable().default(null),
});
export type WorkoutSet = z.infer<typeof workoutSetSchema>;

export const workoutExerciseSchema = z.object({
  /** Instance id (the same exercise can appear twice in one workout). */
  id,
  exerciseId: z.string().min(1),
  /** Snapshot of the catalog name at the time, so history survives catalog renames. */
  name: z.string().min(1),
  /** Columns, in display order. */
  metrics: z.array(metricIdSchema).min(1),
  /** Set types this exercise offers (catalog data + techniques its metrics allow). */
  setTypes: z.array(setTypeIdSchema).min(1).default(['main']),
  /** Unit chosen for a column on this exercise (e.g. lb on one machine). Display only; values stay SI. */
  display: z.partialRecord(metricIdSchema, z.string()).default({}),
  note: textInput('workout_exercises', 'note').default(''),
  /** The planned exercise of the template it came from; null when none. */
  templateExerciseId: id.nullable().default(null),
  /** Exercises of a plan with the same one are a superset (supersets.ts); null = by itself. */
  supersetId: id.nullable().default(null),
  /** What the exercise's progression rule did when it filled these sets in (progression.ts); null = no rule did. */
  progression: z.enum(PROGRESSION_STEPS).nullable().default(null),
  sets: z.array(workoutSetSchema),
});
export type WorkoutExercise = z.infer<typeof workoutExerciseSchema>;

/**
 * A medal this workout earned (performance.ts, ADR 0024): a set, or the session total, that placed
 * in the exercise's top 3 when the workout finished. Stored as an event: later edits, deleted
 * workouts or new catalogue data never rewrite it. The live boards and charts derive from the log.
 */
export const workoutRecordSchema = z.object({
  /** Instance id of the exercise in this workout. */
  exerciseInstanceId: z.string(),
  /** The set that made it; null for a session total (e.g. session volume). */
  setId: z.string().nullable(),
  exerciseId: z.string(),
  /** Which metric: a PerfMetricId (performance.ts). */
  kind: z.string().min(1).max(40),
  /** SI value at the time. */
  value: z.number().finite(),
  /** 1 gold, 2 silver, 3 bronze. */
  rank: z.number().int().min(1).max(3).default(1),
});
export type WorkoutRecord = z.infer<typeof workoutRecordSchema>;

/**
 * One achievement per set (or session total) that holds a medal, with its best medal: what a
 * lifter counts as "a PR". A set that beat e1RM, heaviest and volume at once is one, not three.
 */
/**
 * One achievement per set (or session total) that holds a medal, with its best medal: what a
 * lifter counts as "a PR". A set that beat e1RM, heaviest and volume at once is one, not three.
 * Also takes a viewer copy's records, whose value may be hidden (null).
 */
export type MedalRecord = Omit<WorkoutRecord, 'value'> & { value: number | null };
type Achievement<R> = { key: string; exerciseInstanceId: string; setId: string | null; exerciseId: string; rank: 1 | 2 | 3; records: R[] };
export function recordAchievements<R extends MedalRecord = WorkoutRecord>(records: readonly R[]): Achievement<R>[] {
  const by = new Map<string, Achievement<R>>();
  for (const r of records) {
    const key = r.setId ?? `session:${r.exerciseInstanceId}`;
    const a = by.get(key) ?? by.set(key, { key, exerciseInstanceId: r.exerciseInstanceId, setId: r.setId, exerciseId: r.exerciseId, rank: r.rank as 1 | 2 | 3, records: [] }).get(key)!;
    a.records.push(r);
    if (r.rank < a.rank) a.rank = r.rank as 1 | 2 | 3;
  }
  for (const a of by.values()) a.records.sort((x, y) => x.rank - y.rank);
  return [...by.values()].sort((a, b) => a.rank - b.rank);
}

export const workoutSchema = z.object({
  id,
  /** Empty only while it runs: it is asked for at the end. */
  name: textInput('workouts', 'name'),
  /**
   * Template it started from (or was saved as). Its exercises and sets link to the template's
   * (`templateExerciseId`, `templateSetId`), so the two can be compared exactly (templates.ts).
   */
  templateId: z.string().nullable(),
  /** The template's version (a change number) when this workout started: was it edited since? */
  templateVersion: z.string().nullable().default(null),
  /** The routine workout it was started for (routines.ts); null when not from a routine. */
  scheduled: scheduledRefSchema.nullable().default(null),
  startedAt: isoTime,
  endedAt: isoTime.nullable(),
  note: textInput('workouts', 'note').default(''),
  /** Body mass on the day (kg), for bodyweight volume and records: the latest weigh-in at or before the start, taken at finish. Null = not known then. */
  bodyMassKg: z.number().min(20).max(400).nullable().default(null),
  /** The weigh-in `bodyMassKg` came from; null when none (or it was deleted since). */
  bodyMassWeighInId: id.nullable().default(null),
  exercises: z.array(workoutExerciseSchema),
  /** Medals earned in this workout, written when it finishes (see workoutRecordSchema). */
  records: z.array(workoutRecordSchema).max(5000).default([]),
  /**
   * Who may see this workout (ADR 0029): `default` follows the owner's Workouts setting; the
   * others override it for this workout alone. `only_me` also keeps its PRs off the profile.
   */
  audience: z.enum(['default', 'only_me', 'friends', 'everyone']).default('default'),
  /** Friends tagged as having trained together (user ids). Each must accept before it shows on their profile. */
  companions: z.array(z.uuid()).max(COMPANIONS_MAX).default([]),
  /** When it was last changed (the change's own time): shown as "edited", never a version. */
  updatedAt: isoTime,
});
export type Workout = z.infer<typeof workoutSchema>;

// ── stats ─────────────────────────────────────────────────────────────────────

/** What stats need to know about an exercise beyond the workout document. */
export interface ExerciseFacts {
  muscles: readonly MuscleShare[];
  /** Share of body mass lifted (pull-up ≈ 1, push-up ≈ 0.65, barbell lifts 0). */
  bodyFraction: number;
}

export interface StatContext {
  facts: (exerciseId: string) => ExerciseFacts | undefined;
  bodyMassKg: number | null;
  /** The set types that count, by the lifter's own choice (ADR 0068). */
  counted: CountedSets;
}

/** Completed sets that count toward totals. */
const doneSets = (w: Pick<Workout, 'exercises'>, { counted }: Pick<StatContext, 'counted'>) =>
  w.exercises.flatMap((e) => e.sets.filter((s) => s.doneAt && counted.has(s.type)).map((s) => ({ e, s })));

/** Load × reps of one set, in kg (null when it has no load or no reps metric). */
export function setVolumeKg(e: WorkoutExercise, s: WorkoutSet, ctx: Pick<StatContext, 'facts' | 'bodyMassKg'>): number | null {
  const reps = s.values.reps;
  if (reps == null) return null;
  const facts = ctx.facts(e.exerciseId);
  const hasLoad = e.metrics.some((m) => METRICS.find((d) => d.id === m && 'loadRole' in d));
  if (!hasLoad && !(facts && facts.bodyFraction > 0)) return null;
  const load = effectiveLoadKg(s.values, { bodyFraction: facts?.bodyFraction ?? 0, bodyMassKg: ctx.bodyMassKg });
  return load == null ? null : load * reps;
}

/**
 * Workout-level stats. Each one declares the quantity it is in so screens format it with the
 * user's units. Add a stat here and the active workout, end sheet and recap pick it up.
 */
export const WORKOUT_STATS = [
  {
    id: 'sets',
    label: 'Sets',
    quantity: 'count',
    compute: (w: Pick<Workout, 'exercises'>, ctx: StatContext) => w.exercises.reduce((n, e) => n + setCount(e.sets.filter((s) => s.doneAt && ctx.counted.has(s.type))), 0),
  },
  {
    id: 'volume',
    label: 'Volume',
    quantity: 'load',
    compute: (w: Pick<Workout, 'exercises'>, ctx: StatContext) =>
      doneSets(w, ctx).reduce((sum, { e, s }) => sum + (setVolumeKg(e, s, ctx) ?? 0), 0),
  },
  {
    id: 'reps',
    label: 'Reps',
    quantity: 'count',
    compute: (w: Pick<Workout, 'exercises'>, ctx: StatContext) => doneSets(w, ctx).reduce((sum, { s }) => sum + (s.values.reps ?? 0), 0),
  },
  {
    id: 'distance',
    label: 'Distance',
    quantity: 'distance',
    compute: (w: Pick<Workout, 'exercises'>, ctx: StatContext) => doneSets(w, ctx).reduce((sum, { s }) => sum + (s.values.distance ?? 0), 0),
  },
  {
    // The done sets' own durations (a run, a plank), not the workout's length (workoutLengthMs).
    id: 'time',
    label: 'Timed sets',
    quantity: 'duration',
    compute: (w: Pick<Workout, 'exercises'>, ctx: StatContext) => doneSets(w, ctx).reduce((sum, { s }) => sum + (s.values.duration ?? 0), 0),
  },
  {
    id: 'exercises',
    label: 'Exercises',
    quantity: 'count',
    compute: (w: Pick<Workout, 'exercises'>) => w.exercises.filter((e) => e.sets.some((s) => s.doneAt)).length,
  },
] as const satisfies readonly {
  id: string;
  label: string;
  quantity: 'count' | 'load' | 'duration' | 'distance';
  compute: (w: Pick<Workout, 'exercises'>, ctx: StatContext) => number;
}[];
/** A workout's length, start to finish; up to `now` while it is still going. */
export const workoutLengthMs = (w: Pick<Workout, 'startedAt' | 'endedAt'>, now = Date.now()) => (w.endedAt ? Date.parse(w.endedAt) : now) - Date.parse(w.startedAt);

export type WorkoutStatId = (typeof WORKOUT_STATS)[number]['id'];

/**
 * The one total that best says how much work a workout was: volume when anything was lifted,
 * else distance, else time, else reps, else sets. A sled push logged as weight + distance has no
 * reps, so its volume is 0; it leads with distance instead.
 */
export const HEADLINE_ORDER = ['volume', 'distance', 'time', 'reps', 'sets'] as const satisfies readonly WorkoutStatId[];
export function headlineStat(values: Record<WorkoutStatId, number>): (typeof HEADLINE_ORDER)[number] {
  return HEADLINE_ORDER.find((id) => values[id] > 0) ?? 'sets';
}

/** The side of the body a set trains: null for both at once. */
const sideOf = (type: SetTypeId) => (type === 'left' || type === 'right' ? type : null);

/**
 * Per-muscle stimulus from completed sets: volume split by the exercise's muscle shares, on the side
 * that did it (ADR 0068): a left set is the left side's, a right set the right's, any other both alike.
 * Sets with no load (planks) count their reps/seconds as 1 unit each so they still show.
 * `size` normalises by muscle size (bigger muscles need more volume for the same colour);
 * defaults to 1 until we ship per-muscle sizes.
 */
export function muscleStimulus(
  w: Pick<Workout, 'exercises'>,
  ctx: StatContext,
  size: (slug: string) => number = () => 1,
): Record<string, SideWork> {
  const out: Record<string, SideWork> = {};
  for (const { e, s } of doneSets(w, ctx)) {
    const facts = ctx.facts(e.exerciseId);
    if (!facts) continue;
    const amount = setVolumeKg(e, s, ctx) ?? s.values.reps ?? s.values.duration ?? 1;
    const side = sideOf(s.type);
    for (const m of facts.muscles) {
      const v = (amount * m.share) / size(m.slug);
      out[m.slug] = addWork(out[m.slug], side ? { ...NO_WORK, [side]: v } : { left: v / 2, right: v / 2 });
    }
  }
  return out;
}

export type MuscleGroupStimulus = {
  groupId: string;
  label: string;
  /** Both sides together. */
  value: number;
  work: SideWork;
  /** Leaf muscles of the group that got work, biggest first. */
  muscles: { slug: string; label: string; value: number; work: SideWork }[];
};

/** `muscleStimulus` per leaf muscle: a share tagged on a group is split evenly over its leaf muscles. */
export function stimulusByMuscle(stim: Record<string, SideWork>): Map<MuscleSlug, SideWork> {
  const leaves = new Map<MuscleSlug, SideWork>();
  for (const [slug, v] of Object.entries(stim)) {
    const ids = leavesOfShareSlug(slug);
    for (const id of ids) leaves.set(id, addWork(leaves.get(id), { left: v.left / ids.length, right: v.right / ids.length }));
  }
  return leaves;
}

/** `stimulusByMuscle` rolled up into top-level groups (Chest, Back, …), biggest first. */
export function stimulusByGroup(stim: Record<string, SideWork>): MuscleGroupStimulus[] {
  const leaves = stimulusByMuscle(stim);
  const groups = new Map<string, MuscleGroupStimulus>();
  for (const [slug, work] of leaves) {
    const value = totalWork(work);
    const id = topLevelGroupIdOf(slug);
    const g = groups.get(id) ?? { groupId: id, label: muscleSlugLabel(id), value: 0, work: NO_WORK, muscles: [] };
    g.value += value;
    g.work = addWork(g.work, work);
    g.muscles.push({ slug, label: muscleSlugLabel(slug), value, work });
    groups.set(id, g);
  }
  const out = [...groups.values()].sort((a, b) => b.value - a.value);
  for (const g of out) g.muscles.sort((a, b) => b.value - a.value);
  return out;
}
