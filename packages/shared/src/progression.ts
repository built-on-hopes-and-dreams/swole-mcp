/**
 * Progression rules (ADR 0069): how one exercise moves on from what you did last time, wherever you do
 * it. The rule belongs to the exercise, not to a template, so every plan it stands in starts with
 * today's targets.
 *
 * One rule covers every kind of exercise. Something climbs (reps, seconds, metres) from the bottom of a
 * range to its top; at the top the weight goes up and the climb starts again. A range of one number is
 * "add weight every time"; no weight step is "just do more"; no top is "always one more".
 */
import { z } from 'zod';
import { rangeOf } from './db/limits.ts';
import type { MetricId } from './metrics.ts';
import { compareInstants } from './db/time.ts';
import type { Order, Rec, Where } from './db/sql.ts';
import { setCount, setTypeIdSchema, type SetTypeId } from './set-types.ts';
import type { SetValues, WorkoutExercise, WorkoutSet } from './workout.ts';

/** Columns that can climb. */
export const CLIMB_METRICS = ['reps', 'duration', 'distance', 'calories', 'level', 'height', 'speed'] as const satisfies readonly MetricId[];
export type ClimbMetric = (typeof CLIMB_METRICS)[number];

/** Sets that follow the rule. The others (warm-ups, drop sets, cool-downs) are set up as a part of the working weight. */
export const WORKING_SET_TYPES = ['main', 'left', 'right', 'failure'] as const satisfies readonly SetTypeId[];
const isWorking = (t: SetTypeId) => (WORKING_SET_TYPES as readonly SetTypeId[]).includes(t);

/** Sets one rule may set up. */
export const PROGRESSION_SETS_MAX = 20;
const num = (col: string, o: { int?: boolean } = {}) => {
  const { min, max } = rangeOf('exercise_progressions', col);
  return (o.int ? z.number().int() : z.number()).min(min).max(max);
};
/** In the climbing column's own SI unit: joules are the largest numbers here (20,000 kcal). */
const climbTo = z.number().positive().max(100_000_000);

export const progressionSetSchema = z.object({
  type: setTypeIdSchema,
  /** Percent of the working weight (warm-ups, drop sets, cool-downs). */
  loadPercent: z.number().int().min(5).max(100).nullable().default(null),
  /** What it climbs to in that set, for a set that doesn't follow the rule. Null = the bottom of the range. */
  climb: climbTo.nullable().default(null),
  /** Rest after it; null = the exercise's own rest. */
  restSec: z.number().int().min(0).max(3600).nullable().default(null),
});
export type ProgressionSet = z.infer<typeof progressionSetSchema>;

export const progressionSchema = z
  .object({
    climb: z.enum(CLIMB_METRICS),
    from: climbTo,
    /** The top of the range; null = none. */
    to: climbTo.nullable(),
    /** How much more to go for each time. */
    step: climbTo,
    /** Added to the weight at the top of the range, kg (taken off an assisted exercise's help). Null = the weight stays. */
    loadStepKg: z.number().positive().max(500).nullable(),
    /** After this many misses in a row at one weight, go lighter; null = never. */
    missLimit: num('miss_limit', { int: true }).nullable(),
    deloadPercent: num('deload_percent', { int: true }).nullable(),
    /** The sets to set up, in order; none = the template's, or the exercise's usual number. */
    sets: z.array(progressionSetSchema).max(PROGRESSION_SETS_MAX).default([]),
  })
  .superRefine((r, ctx) => {
    const bad = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (r.to !== null && r.to < r.from) bad('to', 'Max is below min');
    if (r.loadStepKg !== null && r.to === null) bad('to', 'Weight goes up at the top of the range, so the range needs a top');
    if ((r.missLimit === null) !== (r.deloadPercent === null)) bad('missLimit', 'Say both after how many misses and how much lighter, or neither');
    if (r.climb === 'reps') for (const k of ['from', 'to', 'step'] as const) if (r[k] !== null && !Number.isInteger(r[k])) bad(k, 'Reps are whole');
    r.sets.forEach((s, i) => {
      if (isWorking(s.type) && (s.loadPercent !== null || s.climb !== null)) ctx.addIssue({ code: 'custom', path: ['sets', i], message: 'A working set follows the rule: it has no percent or target of its own' });
      if (r.climb === 'reps' && s.climb !== null && !Number.isInteger(s.climb)) ctx.addIssue({ code: 'custom', path: ['sets', i, 'climb'], message: 'Reps are whole' });
    });
    if (r.sets.length && !r.sets.some((s) => isWorking(s.type))) bad('sets', 'Add a working set');
  });
export type Progression = z.infer<typeof progressionSchema>;

/** What the rule did when it filled an exercise in. Stored on the workout, so the card can say why. */
export const PROGRESSION_STEPS = ['start', 'heavier', 'more', 'same', 'lighter', 'top'] as const;
export type ProgressionStep = (typeof PROGRESSION_STEPS)[number];
/** What the rule did, named the way the whole app names it; `why` is for whoever asks (an agent). */
const STEPS: Record<ProgressionStep, { name: string; assisted?: string; why: string }> = {
  start: { name: 'Baseline', why: 'no finished workout to go by yet' },
  heavier: { name: 'Load increase', assisted: 'Assistance decrease', why: 'every working set reached the top of the range' },
  more: { name: 'Increment', why: 'one increment over what the last session reached, at the same load' },
  same: { name: 'Repeat', why: 'the last session missed a target, so it stands' },
  lighter: { name: 'Deload', why: 'too many failed sessions in a row at one load' },
  top: { name: 'Top of range', why: 'every working set is at the top, with no further load step to make' },
};
/** "Load increase"; on an assisted exercise progress is less help. */
export const progressionStepName = (step: ProgressionStep, metrics: readonly MetricId[]): string => (loadMetricOf(metrics) === 'assistance' && STEPS[step].assisted) || STEPS[step].name;
/** The same with its reason. */
export const progressionStepWhy = (step: ProgressionStep, metrics: readonly MetricId[]): string => `${progressionStepName(step, metrics)}: ${STEPS[step].why}`;

/** The column that holds the weight, if the exercise has one. Help counts down: less is harder. */
export const loadMetricOf = (metrics: readonly MetricId[]): 'load' | 'added_load' | 'assistance' | null =>
  (['load', 'added_load', 'assistance'] as const).find((m) => metrics.includes(m)) ?? null;

/** Why a rule doesn't fit an exercise's columns or set types; null when it does. */
export function progressionProblem(r: Progression, e: { name: string; metrics: readonly MetricId[]; setTypes: readonly SetTypeId[] }): { path: (string | number)[]; message: string } | null {
  if (!e.metrics.includes(r.climb)) return { path: ['climb'], message: `${e.name} doesn't record ${r.climb}` };
  const load = loadMetricOf(e.metrics);
  if (r.loadStepKg !== null && !load) return { path: ['loadStepKg'], message: `${e.name} records no weight` };
  if (r.missLimit !== null && !load) return { path: ['missLimit'], message: `${e.name} records no weight to go lighter on` };
  for (const [i, s] of r.sets.entries()) {
    if (!e.setTypes.includes(s.type)) return { path: ['sets', i, 'type'], message: `${e.name} doesn't offer ${s.type} sets` };
    if (s.loadPercent !== null && (!load || load === 'assistance')) return { path: ['sets', i, 'loadPercent'], message: `${e.name} has no weight to take a percent of` };
  }
  return null;
}

/** The sensible rule to begin with, from what the exercise records and its usual numbers. */
export function suggestedProgression(e: { metrics: readonly MetricId[]; defaults: SetValues }, imperial = false): Progression | null {
  const climb = CLIMB_METRICS.find((m) => e.metrics.includes(m));
  if (!climb) return null;
  const weighted = loadMetricOf(e.metrics) !== null;
  const usual = e.defaults[climb];
  const by = { reps: 1, duration: 5, distance: 10, calories: 5 * KCAL, level: 1, height: 0.05, speed: 0.1 }[climb];
  const from = usual && usual > 0 ? usual : { reps: 8, duration: 30, distance: 20, calories: 20 * KCAL, level: 5, height: 0.5, speed: 2 }[climb];
  const room = { reps: 4, duration: 30, distance: 20, calories: 20 * KCAL, level: 5, height: 0.3, speed: 1 }[climb];
  return { climb, from, to: weighted ? from + room : null, step: by, loadStepKg: weighted ? (imperial ? 5 * LB : 2.5) : null, missLimit: weighted ? 3 : null, deloadPercent: weighted ? 10 : null, sets: [] };
}
const LB = 0.45359237;
/** Energy is stored in joules. */
const KCAL = 4184;

// ── what was done before ──────────────────────────────────────────────────────

/** One earlier workout's done sets of the exercise, in order. */
export interface PastSession {
  sets: Pick<WorkoutSet, 'type' | 'values'>[];
}

/** How many earlier workouts a rule looks back over: enough for the longest run of misses. */
const LOOK_BACK = 12;

/** One read of the store; the phone answers at once, the server with a promise. */
export interface StoreRead {
  table: 'workout_exercises' | 'workouts' | 'workout_sets';
  where: Where;
  order: Order;
  limit?: number;
}

/**
 * The reads that give an exercise's latest finished workouts before a time, newest first: only their
 * sets, never whole workouts, because a start waits for it. Driven by `readNow` or `readLater`.
 */
export function* pastSessions(exerciseId: string, before: { startedAt: string; metrics: readonly MetricId[] }): Generator<StoreRead, PastSession[], Rec[]> {
  const instances = yield { table: 'workout_exercises', where: { exercise_id: exerciseId }, order: [['position', 'asc'], ['id', 'asc']] };
  if (!instances.length) return [];
  const workouts = yield {
    table: 'workouts',
    where: { id: { in: [...new Set(instances.map((i) => String(i.workout_id)))] }, ended_at: { ne: null }, started_at: { lt: before.startedAt } },
    order: [['started_at', 'desc'], ['id', 'desc']],
    limit: LOOK_BACK,
  };
  if (!workouts.length) return [];
  const recent = new Set(workouts.map((w) => String(w.id)));
  const inst = instances.filter((i) => recent.has(String(i.workout_id)));
  const sets = yield { table: 'workout_sets', where: { workout_exercise_id: { in: inst.map((i) => String(i.id)) } }, order: [['position', 'asc'], ['id', 'asc']] };
  const byInstance = new Map<string, Rec[]>();
  for (const s of sets) (byInstance.get(String(s.workout_exercise_id)) ?? byInstance.set(String(s.workout_exercise_id), []).get(String(s.workout_exercise_id))!).push(s);
  return [...workouts]
    .sort((a, b) => compareInstants(String(b.started_at), String(a.started_at)) || String(b.id).localeCompare(String(a.id)))
    .map((w) => ({
      sets: inst
        .filter((i) => i.workout_id === w.id)
        .flatMap((i) => byInstance.get(String(i.id)) ?? [])
        .filter((s) => s.done_at != null)
        .map((s) => ({
          type: s.set_type_id as SetTypeId,
          values: Object.fromEntries(before.metrics.filter((m) => s[`m_${m}`] != null).map((m) => [m, Number(s[`m_${m}`])])) as SetValues,
        })),
    }));
}

export function readNow<T>(steps: Generator<StoreRead, T, Rec[]>, read: (q: StoreRead) => Rec[]): T {
  let at = steps.next();
  while (!at.done) at = steps.next(read(at.value));
  return at.value;
}
export async function readLater<T>(steps: Generator<StoreRead, T, Rec[]>, read: (q: StoreRead) => Promise<Rec[]>): Promise<T> {
  let at = steps.next();
  while (!at.done) at = steps.next(await read(at.value));
  return at.value;
}

// ── today's targets ───────────────────────────────────────────────────────────

/** Values that came through another unit and back differ in the last digits. */
const EPS = 1e-6;
const atLeast = (a: number, b: number) => a >= b - EPS * Math.max(1, Math.abs(b));
const sameLoad = (a: number, b: number) => Math.abs(a - b) <= EPS * Math.max(1, Math.abs(a), Math.abs(b));

type Working = { type: SetTypeId; climb: number | null; load: number | null; values: SetValues };
type Side = 'left' | 'right' | 'both';
const sideOf = (t: SetTypeId): Side => (t === 'left' || t === 'right' ? t : 'both');

/** The planned sets with today's targets, each naming the planned set it was made from (null: the rule adds it). */
export interface Targets {
  step: ProgressionStep;
  sets: { from: number | null; type: SetTypeId; values: SetValues; restSec: number | null }[];
}

/**
 * Today's sets: how many and which kind from the rule's own list (else `planned`: the template's, or
 * the exercise's usual ones), and what to go for from the latest workouts (`history`, newest first).
 */
export function targetsFor(r: Progression, planned: readonly Pick<WorkoutSet, 'type' | 'values' | 'restSec'>[], metrics: readonly MetricId[], history: readonly PastSession[]): Targets {
  const load = loadMetricOf(metrics);
  const sign = load === 'assistance' ? -1 : 1;
  const working = (s: PastSession): Working[] =>
    s.sets.filter((x) => isWorking(x.type)).map((x) => ({ type: x.type, climb: x.values[r.climb] ?? null, load: load ? (x.values[load] ?? null) : null, values: x.values }));
  const sessions = history.map(working).filter((s) => s.length > 0);
  const last = sessions[0];

  // The rule's own sets, each keeping the planned set of its kind it stands for (its note, its link to the template).
  const taken = new Set<number>();
  const rows = r.sets.length
    ? r.sets.map((p) => {
        const at = planned.findIndex((x, i) => x.type === p.type && !taken.has(i));
        if (at >= 0) taken.add(at);
        return { from: at < 0 ? null : at, type: p.type, base: at < 0 ? (planned.find((x) => x.type === p.type) ?? planned.find((x) => isWorking(x.type)))?.values ?? {} : planned[at]!.values, restSec: p.restSec ?? (at < 0 ? (planned.at(-1)?.restSec ?? null) : planned[at]!.restSec), set: p };
      })
    : planned.map((x, i) => ({ from: i, type: x.type, base: x.values, restSec: x.restSec, set: null as ProgressionSet | null }));
  // How many sets are the whole of it: the rule's own, else the plan's, but no more than were ever done before (someone
  // who does two of the usual three does all of theirs).
  const most = Math.max(0, ...sessions.slice(1).map((s) => setCount(s))) || Infinity;
  const plan = setsPerSide(planned);
  const wanted = r.sets.length ? setsPerSide(r.sets) : { left: Math.min(plan.left, most), right: Math.min(plan.right, most), both: Math.min(plan.both, most) };

  const reached = (s: Working[]) => r.to !== null && s.every((x) => x.climb !== null && atLeast(x.climb, r.to!)) && enough(s, wanted);
  const missed = (s: Working[]) => s.some((x) => x.climb !== null && !atLeast(x.climb, r.from));
  const heaviest = (s: Working[]) => Math.max(...s.map((x) => (x.load ?? 0) * sign));
  /** An assisted exercise done with no help left: there is nothing more to take off. */
  const unaided = (s: Working[]) => load === 'assistance' && s.every((x) => (x.load ?? 0) <= 0);
  /** Misses in a row at the weight of the last workout. */
  const misses = () => {
    let n = 0;
    for (const s of sessions) {
      if (!missed(s) || !sameLoad(heaviest(s), heaviest(last!))) break;
      n++;
    }
    return n;
  };

  let step: ProgressionStep;
  if (!last) step = 'start';
  else if (reached(last)) step = r.loadStepKg !== null && !unaided(last) ? 'heavier' : 'top';
  else if (r.missLimit !== null && misses() >= r.missLimit) step = 'lighter';
  else step = 'same'; // 'more' once a set's target goes up

  const by = r.loadStepKg ?? 0.5;
  const round = (kg: number) => Math.max(0, Math.round(kg / by) * by);
  const lighter = 1 - (r.deloadPercent ?? 0) / 100;
  const seen: Record<Side, number> = { left: 0, right: 0, both: 0 };
  const target = (type: SetTypeId, base: SetValues): SetValues => {
    if (!last) return { ...base, [r.climb]: r.from };
    const side = sideOf(type);
    const n = seen[side]++;
    // The same set last time: the nth on that side, or the last one there was, or whatever was done.
    const own = last.filter((x) => sideOf(x.type) === side);
    const list = own.length ? own : last;
    const was = list[n] ?? list.at(-1)!;
    const out: SetValues = { ...was.values };
    const kg = was.load ?? (load ? (base[load] ?? null) : null);
    if (step === 'heavier') {
      out[load!] = Math.max(0, (kg ?? 0) + sign * r.loadStepKg!);
      out[r.climb] = r.from;
    } else if (step === 'lighter') {
      // At least one step of the weight, however small a percentage of it is.
      if (load && kg !== null) out[load] = load === 'assistance' ? Math.max(round(kg * (2 - lighter)), kg + by) : Math.max(0, Math.min(round(kg * lighter), kg - by));
      out[r.climb] = r.from;
    } else {
      const did = was.climb ?? 0;
      const next = Math.max(r.from, Math.min(r.to ?? Infinity, did + r.step));
      if (next > Math.max(did, r.from) + EPS) step = step === 'top' ? 'top' : 'more';
      out[r.climb] = next;
      if (load && kg !== null) out[load] = kg;
    }
    return out;
  };

  const made = rows.map((row) => ({ ...row, values: isWorking(row.type) ? target(row.type, row.base) : { ...row.base } }));
  const top = load && load !== 'assistance' ? Math.max(0, ...made.filter((x) => isWorking(x.type)).map((x) => x.values[load] ?? 0)) : 0;
  return {
    step,
    sets: made.map(({ from, type, values, restSec, set }) => {
      if (!set || isWorking(type)) return { from, type, values, restSec };
      const out: SetValues = { ...values, [r.climb]: set.climb ?? r.from };
      if (load && set.loadPercent !== null && top > 0) out[load] = round((top * set.loadPercent) / 100);
      return { from, type, values: out, restSec };
    }),
  };
}

const setsPerSide = (sets: readonly { type: SetTypeId }[]) => {
  const n: Record<Side, number> = { left: 0, right: 0, both: 0 };
  for (const s of sets) if (isWorking(s.type)) n[sideOf(s.type)]++;
  return n;
};
/** Every set that is set up was done: one short of them isn't the top yet. A set for both sides asks a one-sided exercise for a pair, and the other way round. */
const enough = (done: readonly { type: SetTypeId }[], want: Record<Side, number>) => {
  const got = setsPerSide(done);
  if (want.left || want.right) return got.both + got.left >= want.both + want.left && got.both + got.right >= want.both + want.right;
  return got.both + Math.min(got.left, got.right) >= want.both;
};

/** An exercise of a new workout, filled in by its rule. New sets take ids from `uuid`, in order. */
export function progressed<E extends WorkoutExercise>(e: E, r: Progression, history: readonly PastSession[], uuid: () => string): E {
  const { step, sets } = targetsFor(r, e.sets, e.metrics, history);
  return {
    ...e,
    progression: step,
    sets: sets.map((s) => {
      const was = s.from === null ? undefined : e.sets[s.from];
      return { id: was?.id ?? uuid(), type: s.type, values: s.values, restSec: s.restSec, note: was?.note ?? '', doneAt: null, templateSetId: was?.templateSetId ?? null, turn: was?.turn ?? null };
    }),
  };
}
