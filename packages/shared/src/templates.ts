/**
 * Workout templates (docs/decisions/0023-templates-and-history.md).
 *
 * A template is a plan in the same shape as a workout's exercises, so one set of screens and one
 * editor serve both. A workout started from a template links each exercise and set to the template
 * row it came from (`templateExerciseId`, `templateSetId`: ADR 0047 replaces ADR 0023's id reuse); at
 * the end, `templateChanges` compares the plan the user actually followed with the template by those
 * links (moves, swaps and edits are told apart exactly), and `applyPlan` writes it back.
 */
import { z } from 'zod';
import type { MetricId } from './metrics.ts';
import type { SetTypeId } from './set-types.ts';
import { setCount, setLabels } from './set-types.ts';
import { blocksOf, takenOut, tidySupersets, withSuperset, type Block } from './supersets.ts';
import type { ScheduledRef } from './routines.ts';
import { workoutExerciseSchema, workoutSetSchema, type SetValues, type Workout, type WorkoutExercise, type WorkoutSet } from './workout.ts';
import { textInput } from './db/limits.ts';

const isoTime = z.iso.datetime({ offset: true });

/** A planned set: a workout set that is never done and links to nothing. */
export const templateSetSchema = workoutSetSchema.extend({ doneAt: z.null().default(null), templateSetId: z.null().default(null) });
export const templateExerciseSchema = workoutExerciseSchema.extend({ templateExerciseId: z.null().default(null), sets: z.array(templateSetSchema) });
export type TemplateExercise = z.infer<typeof templateExerciseSchema>;

export const templateSchema = z.object({
  id: z.uuid(),
  name: textInput('templates', 'name', { trim: true }),
  note: textInput('templates', 'note').default(''),
  exercises: z.array(templateExerciseSchema),
  createdAt: isoTime,
  /** When it was last changed (the change's own time), never a version. */
  updatedAt: isoTime,
});
export type Template = z.infer<typeof templateSchema>;

/** Anything with exercises in the workout shape: a workout or a template. */
export type Plan = { exercises: readonly WorkoutExercise[] };

/** Which template exercise / set a plan's exercise / set stands for: its link, or its own id in a template. */
export const planExerciseKey = (e: Pick<WorkoutExercise, 'id' | 'templateExerciseId'>): string => e.templateExerciseId ?? e.id;
export const planSetKey = (s: Pick<WorkoutSet, 'id' | 'templateSetId'>): string => s.templateSetId ?? s.id;

/** How a workout's exercises and sets map onto the template rows written from it. */
export interface PlanLinks {
  exercises: Map<string, string>;
  sets: Map<string, string>;
}

const plannedSet = (s: WorkoutSet, id: string, note: string) => ({
  id,
  type: s.type,
  values: { ...s.values },
  restSec: s.restSec,
  note,
  doneAt: null,
  templateSetId: null,
  turn: s.turn,
});

/**
 * The template rewritten from what the user planned in a workout: exercises, order, sets, types,
 * values, rests, exercise notes and column units. A set's own note is a session note ("felt easy"),
 * so the template keeps its own note for sets it already had. A linked exercise or set keeps its
 * template row; anything new gets a new id. `links` says which template row each workout row is now.
 * The sets of an exercise its progression rule filled in were the rule's, not the user's plan, so the
 * template keeps its own there (ADR 0069).
 */
export function applyPlan(t: Template, plan: Plan, o: { now: string; uuid: () => string }): { template: Template; links: PlanLinks } {
  const keptExercises = new Set(t.exercises.map((e) => e.id));
  const keptSets = new Map(t.exercises.flatMap((e) => e.sets.map((s) => [s.id, s.note] as const)));
  const before = new Map(t.exercises.map((e) => [e.id, e]));
  const links: PlanLinks = { exercises: new Map(), sets: new Map() };
  // A rule-filled exercise keeps the template's own sets. Whoever left a superset in the workout leaves it here too, so its rounds still end in their rest.
  let own = t.exercises;
  const followed = new Map(plan.exercises.map((e) => [e.templateExerciseId, e.supersetId]));
  for (const b of blocksOf(t.exercises)) {
    if (!b.superset) continue;
    const now = b.exercises.map((e) => followed.get(e.id) ?? null);
    const stays = now.find((g, i) => g !== null && now.indexOf(g) !== i) ?? null;
    b.exercises.forEach((e, i) => {
      if (stays === null || now[i] !== stays) own = takenOut(own, e.id);
    });
  }
  const ownSets = new Map(own.map((e) => [e.id, e.sets]));
  const exercises = plan.exercises.map((e) => {
    const id = e.templateExerciseId && keptExercises.has(e.templateExerciseId) ? e.templateExerciseId : o.uuid();
    links.exercises.set(e.id, id);
    const was = before.get(id);
    if (e.progression && was?.exerciseId === e.exerciseId) {
      // Its sets' places in a superset are the user's all the same.
      const turns = new Map(e.sets.map((s) => [s.templateSetId, s.turn]));
      for (const s of e.sets) if (s.templateSetId && keptSets.has(s.templateSetId)) links.sets.set(s.id, s.templateSetId);
      return { ...e, id, templateExerciseId: null, progression: null, display: { ...e.display }, sets: ownSets.get(id)!.map((s) => ({ ...s, turn: turns.get(s.id) ?? null })) };
    }
    return {
      ...e,
      id,
      templateExerciseId: null,
      progression: null,
      display: { ...e.display },
      sets: e.sets.map((s) => {
        const sid = s.templateSetId && keptSets.has(s.templateSetId) ? s.templateSetId : o.uuid();
        links.sets.set(s.id, sid);
        return plannedSet(s, sid, keptSets.get(sid) ?? '');
      }),
    };
  });
  // Its superset, when made or put in another order in the workout, rests after its rounds.
  let made: Template['exercises'] = tidySupersets(exercises);
  const filled = new Set(plan.exercises.filter((e) => e.progression).map((e) => links.exercises.get(e.id)!));
  const standing = new Set(blocksOf(t.exercises).map(orderOf));
  for (const b of blocksOf(made))
    if (b.superset && !standing.has(orderOf(b)) && b.exercises.some((e) => filled.has(e.id)))
      made = withSuperset(made, { id: b.key, instanceIds: b.exercises.map((e) => e.id), setIds: b.turns.map((x) => x.set.id) });
  return { template: { ...t, updatedAt: o.now, exercises: made }, links };
}

/** A block's sets in the order they are done, as one text. */
const orderOf = (b: Block) => b.turns.map((x) => x.set.id).join();

/** A new template from a workout's plan, with the links that make the workout as if started from it. */
export function templateFromPlan(plan: Plan, o: { id: string; name: string; note?: string; now: string; uuid: () => string }): { template: Template; links: PlanLinks } {
  const links: PlanLinks = { exercises: new Map(), sets: new Map() };
  const exercises = plan.exercises.map((e) => {
    const id = o.uuid();
    links.exercises.set(e.id, id);
    return {
      ...e,
      id,
      templateExerciseId: null,
      progression: null,
      display: { ...e.display },
      sets: e.sets.map((s) => {
        const sid = o.uuid();
        links.sets.set(s.id, sid);
        return plannedSet(s, sid, '');
      }),
    };
  });
  return { template: { id: o.id, name: o.name.trim().slice(0, 80), note: o.note ?? '', createdAt: o.now, updatedAt: o.now, exercises }, links };
}

/** A copy with fresh ids, so the copy and the original never match each other's workouts. */
export function copyTemplate(t: Template, o: { id: string; name: string; now: string; uuid: () => string }): Template {
  return {
    ...t,
    id: o.id,
    name: o.name,
    createdAt: o.now,
    updatedAt: o.now,
    exercises: t.exercises.map((e) => ({ ...e, id: o.uuid(), display: { ...e.display }, sets: e.sets.map((s) => ({ ...s, id: o.uuid(), values: { ...s.values } })) })),
  };
}

/**
 * A name that no other template has: "Push", then "Push 2", "Push 3". Case and spaces don't make
 * two names different. `own` is the template being named, which may keep its name.
 */
export function uniqueTemplateName(name: string, others: readonly { id: string; name: string }[], own?: string): string {
  const base = name.trim().replace(/\s+/g, ' ') || 'Template';
  const taken = new Set(others.filter((o) => o.id !== own).map((o) => o.name.trim().replace(/\s+/g, ' ').toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  // Room for " 99" within the 80-letter limit: only a name that needs a number is shortened.
  const stem = base.replace(/\s+\d+$/, '').slice(0, 76).trimEnd();
  for (let n = 2; ; n++) if (!taken.has(`${stem} ${n}`.toLowerCase())) return `${stem} ${n}`;
}

// ── changes ───────────────────────────────────────────────────────────────────

export type TemplateChange =
  | { kind: 'added'; exercise: string; sets: number }
  | { kind: 'removed'; exercise: string }
  | { kind: 'swapped'; from: string; to: string }
  | { kind: 'order' }
  /** Exercises were put in a superset, taken out of one, or its sets were put in another order. */
  | { kind: 'superset' }
  | { kind: 'sets'; exercise: string; from: number; to: number }
  /** One column changed on some sets. `from`/`to` are SI, one entry per changed set, in order. */
  | { kind: 'values'; exercise: string; metric: MetricId; from: (number | null)[]; to: (number | null)[]; display: WorkoutExercise['display'] }
  | { kind: 'rest'; exercise: string; from: (number | null)[]; to: (number | null)[] }
  | { kind: 'type'; exercise: string; set: string; from: SetTypeId; to: SetTypeId }
  | { kind: 'note'; exercise: string }
  /** A column shown in another unit (kg → lb). `from`/`to` are unit ids; null = the profile's default. */
  | { kind: 'unit'; exercise: string; metric: MetricId; from: string | null; to: string | null };

const same = (a: number | null | undefined, b: number | null | undefined) => (a == null && b == null) || (a != null && b != null && Math.abs(a - b) < 1e-9);

/**
 * What the user changed against the template, in the order they'd read it: added, removed and
 * swapped exercises first, then each kept exercise's own changes, then the order. Sets that were
 * planned but skipped are still in the plan, so skipping is not a change. Empty = nothing to save.
 */
export function templateChanges(plan: Plan, t: Pick<Template, 'exercises'>): TemplateChange[] {
  const out: TemplateChange[] = [];
  const before = new Map(t.exercises.map((e) => [e.id, e]));
  const after = new Set(plan.exercises.map(planExerciseKey));
  for (const e of plan.exercises) {
    const o = before.get(planExerciseKey(e));
    if (!o) out.push({ kind: 'added', exercise: e.name, sets: setCount(e.sets) });
    else if (o.exerciseId !== e.exerciseId) out.push({ kind: 'swapped', from: o.name, to: e.name });
  }
  for (const o of t.exercises) if (!after.has(o.id)) out.push({ kind: 'removed', exercise: o.name });

  for (const e of plan.exercises) {
    const o = before.get(planExerciseKey(e));
    if (!o || o.exerciseId !== e.exerciseId) continue;
    if (e.note.trim() !== o.note.trim()) out.push({ kind: 'note', exercise: e.name });
    for (const m of e.metrics.filter((x) => o.metrics.includes(x))) {
      const from = o.display[m] ?? null;
      const to = e.display[m] ?? null;
      if (from !== to) out.push({ kind: 'unit', exercise: e.name, metric: m, from, to });
    }
    // Its progression rule set these sets up: today's targets are not a change to the plan.
    if (e.progression) continue;
    if (o.sets.length !== e.sets.length) {
      // A left and right pair is one set, but one side more is still a change to tell.
      const count = setCount(o.sets) === setCount(e.sets) ? (s: readonly WorkoutSet[]) => s.length : setCount;
      out.push({ kind: 'sets', exercise: e.name, from: count(o.sets), to: count(e.sets) });
    }
    const oldSets = new Map(o.sets.map((s) => [s.id, s]));
    const labels = setLabels(e.sets);
    const kept = e.sets.map((s, i) => ({ s, old: oldSets.get(planSetKey(s)), label: labels[i]! })).filter((x) => x.old);
    // Only columns both sides log: a column the library added since (filled with its default at the
    // start) is not something the user changed.
    for (const m of e.metrics.filter((x) => o.metrics.includes(x))) {
      const changed = kept.filter(({ s, old }) => !same(s.values[m], old!.values[m]));
      if (changed.length)
        out.push({ kind: 'values', exercise: e.name, metric: m, from: changed.map((c) => c.old!.values[m] ?? null), to: changed.map((c) => c.s.values[m] ?? null), display: e.display });
    }
    const rests = kept.filter(({ s, old }) => !same(s.restSec, old!.restSec));
    if (rests.length) out.push({ kind: 'rest', exercise: e.name, from: rests.map((r) => r.old!.restSec), to: rests.map((r) => r.s.restSec) });
    for (const { s, old, label } of kept) if (s.type !== old!.type) out.push({ kind: 'type', exercise: e.name, set: label, from: old!.type, to: s.type });
  }

  const order = (ids: string[]) => ids.filter((id) => before.has(id) && after.has(id));
  const a = order(t.exercises.map((e) => e.id));
  const b = order(plan.exercises.map(planExerciseKey));
  if (a.some((id, i) => id !== b[i])) out.push({ kind: 'order' });
  if (supersetsOf(plan.exercises, t.exercises) !== supersetsOf(t.exercises, plan.exercises)) out.push({ kind: 'superset' });
  return out;
}

/** A plan's supersets as one text: who is in each, and the order of the sets the other plan has too. */
function supersetsOf(of: readonly WorkoutExercise[], other: readonly WorkoutExercise[]): string {
  const there = new Set(other.flatMap((e) => e.sets.map(planSetKey)));
  return blocksOf(of)
    .filter((b) => b.superset)
    .map((b) => `${b.exercises.map(planExerciseKey).join('+')}:${b.turns.map((x) => planSetKey(x.set)).filter((k) => there.has(k)).join(',')}`)
    .sort()
    .join('|');
}

/**
 * The workout as a template would start it: every exercise and set of the template, each linked to
 * its template row, nothing done. `resolve` gives an exercise's current library entry, so a template
 * made before the user changed their own exercise's columns starts with today's columns.
 */
export function workoutFromTemplate(
  t: Template,
  o: {
    id: string;
    now: string;
    uuid: () => string;
    /** The template's version (a change number) as it starts. */
    templateVersion?: string | null;
    /** The routine workout it is started for. */
    scheduled?: ScheduledRef | null;
    resolve?: (exerciseId: string) => { name: string; metrics: readonly MetricId[]; setTypes: readonly SetTypeId[]; defaults: SetValues } | undefined;
  },
): Workout {
  return {
    id: o.id,
    name: t.name,
    templateId: t.id,
    templateVersion: o.templateVersion ?? null,
    audience: 'default',
    companions: [],
    scheduled: o.scheduled ?? null,
    startedAt: o.now,
    endedAt: null,
    note: '',
    bodyMassKg: null,
    bodyMassWeighInId: null,
    records: [],
    updatedAt: o.now,
    exercises: t.exercises.map((e) => {
      const cur = o.resolve?.(e.exerciseId);
      const metrics = cur ? [...cur.metrics] : [...e.metrics];
      const setTypes = cur ? [...cur.setTypes] : [...e.setTypes];
      const keep = (values: SetValues): SetValues =>
        Object.fromEntries(metrics.map((m) => [m, values[m] ?? (e.metrics.includes(m) ? undefined : cur?.defaults[m])]).filter(([, v]) => v != null));
      const display = Object.fromEntries(Object.entries(e.display).filter(([m]) => metrics.includes(m as MetricId)));
      return {
        ...e,
        id: o.uuid(),
        templateExerciseId: e.id,
        progression: null,
        name: cur?.name ?? e.name,
        metrics,
        setTypes,
        display,
        sets: e.sets.map((s) => ({ ...s, id: o.uuid(), templateSetId: s.id, type: setTypes.includes(s.type) ? s.type : 'main', values: keep(s.values), doneAt: null })),
      };
    }),
  };
}
