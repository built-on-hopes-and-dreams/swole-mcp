/**
 * Workout templates (docs/decisions/0023-templates-and-history.md).
 *
 * A template is a plan in the same shape as a workout's exercises, so one set of screens and one
 * editor serve both. A workout started from a template copies its exercise and set ids; at the
 * end, `templateChanges` compares the plan the user actually followed with the template by those
 * ids (moves, swaps and edits are told apart exactly), and `applyPlan` writes it back.
 */
import { z } from 'zod';
import type { MetricId } from './metrics.ts';
import type { SetTypeId } from './set-types.ts';
import { setLabels } from './set-types.ts';
import type { ScheduledRef } from './routines.ts';
import { workoutExerciseSchema, workoutSetSchema, type SetValues, type Workout, type WorkoutExercise } from './workout.ts';

const isoTime = z.iso.datetime({ offset: true });

/** A planned set: a workout set that is never done. */
export const templateSetSchema = workoutSetSchema.extend({ doneAt: z.null().default(null) });
export const templateExerciseSchema = workoutExerciseSchema.extend({ sets: z.array(templateSetSchema) });
export type TemplateExercise = z.infer<typeof templateExerciseSchema>;

export const templateSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(80),
  note: z.string().max(2000).default(''),
  exercises: z.array(templateExerciseSchema),
  createdAt: isoTime,
  /** Last local edit; last-write-wins key for sync. */
  updatedAt: isoTime,
});
export type Template = z.infer<typeof templateSchema>;

/** Anything with exercises in the workout shape: a workout, a draft, a template. */
export type Plan = { exercises: readonly WorkoutExercise[] };

const plannedSet = (s: WorkoutExercise['sets'][number], note: string) => ({
  id: s.id,
  type: s.type,
  values: { ...s.values },
  restSec: s.restSec,
  note,
  doneAt: null,
});

/**
 * The template rewritten from what the user planned in a workout: exercises, order, sets, types,
 * values, rests, exercise notes and column units. A set's own note is a session note ("felt easy"),
 * so the template keeps its own note for sets it already had.
 */
export function applyPlan(t: Template, plan: Plan, now: string): Template {
  const notes = new Map(t.exercises.flatMap((e) => e.sets.map((s) => [s.id, s.note] as const)));
  return {
    ...t,
    updatedAt: now,
    exercises: plan.exercises.map((e) => ({
      ...e,
      display: { ...e.display },
      sets: e.sets.map((s) => plannedSet(s, notes.get(s.id) ?? '')),
    })),
  };
}

/** A new template from a workout's plan. Ids are kept: the workout links to it as if started from it. */
export function templateFromPlan(plan: Plan, o: { id: string; name: string; note?: string; now: string }): Template {
  return {
    id: o.id,
    name: o.name.trim().slice(0, 80),
    note: o.note ?? '',
    createdAt: o.now,
    updatedAt: o.now,
    exercises: plan.exercises.map((e) => ({ ...e, display: { ...e.display }, sets: e.sets.map((s) => plannedSet(s, '')) })),
  };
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
  const after = new Set(plan.exercises.map((e) => e.id));
  for (const e of plan.exercises) {
    const o = before.get(e.id);
    if (!o) out.push({ kind: 'added', exercise: e.name, sets: e.sets.length });
    else if (o.exerciseId !== e.exerciseId) out.push({ kind: 'swapped', from: o.name, to: e.name });
  }
  for (const o of t.exercises) if (!after.has(o.id)) out.push({ kind: 'removed', exercise: o.name });

  for (const e of plan.exercises) {
    const o = before.get(e.id);
    if (!o || o.exerciseId !== e.exerciseId) continue;
    if (o.sets.length !== e.sets.length) out.push({ kind: 'sets', exercise: e.name, from: o.sets.length, to: e.sets.length });
    const oldSets = new Map(o.sets.map((s) => [s.id, s]));
    const labels = setLabels(e.sets);
    const kept = e.sets.map((s, i) => ({ s, old: oldSets.get(s.id), label: labels[i]! })).filter((x) => x.old);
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
    for (const m of e.metrics.filter((x) => o.metrics.includes(x))) {
      const from = o.display[m] ?? null;
      const to = e.display[m] ?? null;
      if (from !== to) out.push({ kind: 'unit', exercise: e.name, metric: m, from, to });
    }
    if (e.note.trim() !== o.note.trim()) out.push({ kind: 'note', exercise: e.name });
  }

  const order = (ids: string[]) => ids.filter((id) => before.has(id) && after.has(id));
  const a = order(t.exercises.map((e) => e.id));
  const b = order(plan.exercises.map((e) => e.id));
  if (a.some((id, i) => id !== b[i])) out.push({ kind: 'order' });
  return out;
}

/**
 * The workout as a template would start it: every exercise and set of the template, ids kept,
 * nothing done. `resolve` gives an exercise's current library entry, so a template made before
 * the user changed their own exercise's columns starts with today's columns.
 */
export function workoutFromTemplate(
  t: Template,
  o: {
    id: string;
    now: string;
    /** The routine workout it is started for. */
    scheduled?: ScheduledRef | null;
    resolve?: (exerciseId: string) => { name: string; metrics: readonly MetricId[]; setTypes: readonly SetTypeId[]; defaults: SetValues } | undefined;
  },
): Workout {
  return {
    id: o.id,
    name: t.name,
    templateId: t.id,
    templateUpdatedAt: t.updatedAt,
    audience: 'default',
    companions: [],
    scheduled: o.scheduled ?? null,
    startedAt: o.now,
    endedAt: null,
    note: '',
    bodyMassKg: null,
    records: [],
    updatedAt: o.now,
    exercises: t.exercises.map((e) => {
      const cur = o.resolve?.(e.exerciseId);
      const metrics = cur ? [...cur.metrics] : [...e.metrics];
      const setTypes = cur ? [...cur.setTypes] : [...e.setTypes];
      const keep = (values: SetValues): SetValues =>
        Object.fromEntries(metrics.map((m) => [m, values[m] ?? (e.metrics.includes(m) ? undefined : cur?.defaults[m])]).filter(([, v]) => v != null));
      return {
        ...e,
        name: cur?.name ?? e.name,
        metrics,
        setTypes,
        display: { ...e.display },
        sets: e.sets.map((s) => ({ ...s, type: setTypes.includes(s.type) ? s.type : 'main', values: keep(s.values), doneAt: null })),
      };
    }),
  };
}
