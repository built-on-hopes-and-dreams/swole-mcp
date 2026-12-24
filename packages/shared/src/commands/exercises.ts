/**
 * Exercise commands: look up the catalogue and your own exercises, read an exercise's history,
 * make and change your own, and keep favourites and notes. The search here is literal on
 * purpose: words are matched as typed against names and aliases, and the agent decides what to
 * search for (a synonym, another word, a muscle or pattern filter). No ranking rules live here.
 */
import { z } from 'zod';
import { summarizeExercise } from '../exercise-stats.ts';
import {
  ALIASES_MAX,
  CATEGORIES,
  CUSTOM_METRICS,
  EQUIPMENT,
  EXERCISE_METRICS_MAX,
  MOVEMENT_PATTERNS,
  bodyShareOf,
  categoryIdSchema,
  columnsFromPick,
  customExerciseSchema,
  equipmentIdSchema,
  exercisePrefSchema,
  exerciseSchema,
  usableUnits,
  mainMuscleGroup,
  movementPatternSchema,
  structuralSetTypes,
  unitChoicesFor,
  type CustomExercise,
} from '../exercises.ts';
import { METRICS, type MetricId } from '../metrics.ts';
import type { ExercisePref } from '../exercises.ts';
import { MUSCLE_TREE, isMuscleShareSlug, leavesOfShareSlug, type MuscleTreeNode } from '../muscles/taxonomy.ts';
import { muscleAllocationSchema } from '../muscles/types.ts';
import { exerciseSeries } from '../performance.ts';
import { progressionProblem, progressionSchema, progressionStepWhy } from '../progression.ts';
import { addedExercise, countedFor, ruled } from './workouts.ts';
import { SET_TYPES } from '../set-types.ts';
import { QUANTITIES } from '../units.ts';
import { metricIdSchema } from '../workout.ts';
import { routineTemplateIds } from '../routines.ts';
import type { BaseTx } from '../db/tx.ts';
import { commandUuid } from '../db/ids.ts';
import { CATALOGUE_ACCOUNT } from '../db/registry.ts';
import { numberInput, textInput } from '../db/limits.ts';
import { latestWeighIn, workoutsWhere } from './data.ts';
import { CommandError, checkVersion, defineCommand, idempotencyKeySchema, noticeSchema, optionalVersionSchema, versionSchema } from './define.ts';
import { libraryEntry, loadLibrary, offeredSetTypes, type LibraryEntry } from './plan.ts';

// ── views ─────────────────────────────────────────────────────────────────────

const exerciseOut = z.object({
  id: z.string(),
  /** Your own exercises only: pass it back to change or delete one. */
  version: z.string().nullable(),
  own: z.boolean(),
  deleted: z.boolean(),
  name: z.string(),
  aliases: z.array(z.string()),
  muscles: z.array(z.object({ slug: z.string(), share: z.number() })),
  mainMuscleGroup: z.string().nullable(),
  bodyFraction: z.number(),
  categories: z.array(z.string()),
  equipment: z.array(z.string()),
  movementPattern: z.string(),
  metrics: z.array(z.string()),
  setTypes: z.array(z.string()),
  defaultSetCount: z.number(),
  defaults: z.record(z.string(), z.number()),
  favorite: z.boolean(),
});

function exerciseView(e: LibraryEntry, favorite: boolean) {
  const x = e.exercise;
  return {
    id: x.id,
    version: e.own ? e.version : null,
    own: e.own,
    deleted: e.deleted,
    name: x.name,
    aliases: x.aliases,
    muscles: x.muscles,
    mainMuscleGroup: mainMuscleGroup(x.muscles),
    bodyFraction: x.bodyFraction,
    categories: x.categories,
    equipment: x.equipment,
    movementPattern: x.movementPattern,
    metrics: x.metrics,
    setTypes: offeredSetTypes(x),
    defaultSetCount: x.defaultSetCount,
    defaults: x.defaults as Record<string, number>,
    favorite,
  };
}

/** The library entry for an id (catalogue or own, archived too). */
async function entryOf(tx: BaseTx, exerciseId: string, path: (string | number)[]): Promise<LibraryEntry> {
  const e = await libraryEntry(tx, exerciseId);
  if (!e) throw new CommandError('not_found', `No exercise with id ${exerciseId}. Use find_exercises to get ids.`, { path, entity: 'exercise', id: exerciseId });
  return e;
}

const reads = { actors: ['app', 'agent'] as const, runsOn: 'both' as const };
const writes = { actors: ['app', 'agent'] as const, runsOn: 'both' as const };

// ── reference ─────────────────────────────────────────────────────────────────

const treeOut = (nodes: readonly MuscleTreeNode[]): unknown[] => nodes.map((n) => ({ id: n.id, label: n.label, kind: n.kind, children: treeOut(n.children) }));

export const getReference = defineCommand({
  name: 'get_reference',
  title: 'Get the vocabularies',
  description:
    'Every id the other tools accept: muscles (a tree of groups and muscles; filter or allocate by any of them), equipment, categories, movement patterns, set types (`counts`: whether this user counts them in totals, records and muscle work), metrics (columns) with their SI unit, display units and limits, and which columns a user-made exercise may have. Read it once before searching by muscle or making an exercise.',
  ...reads,
  scopes: ['read'],
  input: z.strictObject({}),
  output: z.object({
    muscles: z.array(z.unknown()),
    equipment: z.array(z.object({ id: z.string(), label: z.string() })),
    categories: z.array(z.object({ id: z.string(), label: z.string() })),
    movementPatterns: z.array(z.object({ id: z.string(), label: z.string() })),
    setTypes: z.array(z.object({ id: z.string(), label: z.string(), counts: z.boolean(), detail: z.string() })),
    metrics: z.array(
      z.object({ id: z.string(), label: z.string(), siUnit: z.string(), displayUnits: z.array(z.string()), better: z.string(), max: z.number().nullable(), wholeNumbers: z.boolean() }),
    ),
    customExerciseMetrics: z.array(z.string()),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run(_, tx) {
    const counted = await countedFor(tx);
    return {
      muscles: treeOut(MUSCLE_TREE),
      equipment: EQUIPMENT.map(({ id, label }) => ({ id, label })),
      categories: CATEGORIES.map(({ id, label }) => ({ id, label })),
      movementPatterns: MOVEMENT_PATTERNS.map(({ id, label }) => ({ id, label })),
      setTypes: SET_TYPES.map(({ id, label, detail }) => ({ id, label, counts: counted.has(id), detail })),
      metrics: METRICS.map((m) => {
        const q = m.quantity === 'count' ? null : QUANTITIES.find((x) => x.id === m.quantity)!;
        const def = m as { max?: number; integer?: boolean };
        return { id: m.id, label: m.label, siUnit: q ? q.si : 'count', displayUnits: q ? [...q.units] : [], better: m.better, max: def.max ?? null, wholeNumbers: def.integer === true };
      }),
      customExerciseMetrics: [...CUSTOM_METRICS],
    };
  },
});

// ── finding exercises ─────────────────────────────────────────────────────────

const muscleFilter = z
  .string()
  .refine(isMuscleShareSlug, { message: 'unknown muscle or group; see get_reference' })
  .describe('A muscle or muscle group id from get_reference. Matches exercises that put any share of the work on it.');

export const findExercises = defineCommand({
  name: 'find_exercises',
  title: 'Find exercises',
  description:
    "Searches the catalogue and your own exercises. `query` is literal: every word must appear in the name or an alias (any case), so try other words or filters if nothing comes back. Filters combine (all must hold). Results are in name order, with each exercise's columns (`metrics`) and offered `setTypes`, which templates and workouts must use.",
  ...reads,
  scopes: ['read'],
  input: z.strictObject({
    query: z.string().max(100).default('').describe('Words that must all appear in the name or an alias. Empty = no word filter.'),
    muscle: muscleFilter.optional(),
    equipment: z.array(equipmentIdSchema).max(10).optional().describe('Matches exercises that use any of these.'),
    category: categoryIdSchema.optional(),
    movementPattern: movementPatternSchema.optional(),
    mine: z.boolean().default(false).describe('Only your own exercises.'),
    favorites: z.boolean().default(false).describe('Only your favourites.'),
    limit: z.number().int().min(1).max(200).default(50),
    offset: z.number().int().min(0).default(0),
  }),
  output: z.object({ total: z.number(), exercises: z.array(exerciseOut) }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run(input, tx) {
    const library = await loadLibrary(tx);
    const words = input.query.toLowerCase().split(/\s+/).filter(Boolean);
    const leaves = input.muscle ? new Set<string>(leavesOfShareSlug(input.muscle)) : null;
    const hits = [...library.values()].filter((e) => {
      if (e.deleted) return false;
      const x = e.exercise;
      const favorite = e.pref?.favorite ?? false;
      if (input.mine && !e.own) return false;
      if (input.favorites && !favorite) return false;
      if (input.category && !x.categories.includes(input.category)) return false;
      if (input.movementPattern && x.movementPattern !== input.movementPattern) return false;
      if (input.equipment && !input.equipment.some((q) => x.equipment.includes(q))) return false;
      if (leaves && !x.muscles.some((m) => m.share > 0 && leavesOfShareSlug(m.slug).some((l) => leaves.has(l)))) return false;
      if (words.length) {
        const text = [x.name, ...x.aliases].join('\n').toLowerCase();
        if (!words.every((w) => text.includes(w))) return false;
      }
      return true;
    });
    hits.sort((a, b) => a.exercise.name.localeCompare(b.exercise.name) || a.exercise.id.localeCompare(b.exercise.id));
    return {
      total: hits.length,
      exercises: hits
        .slice(input.offset, input.offset + input.limit)
        .map((e) => exerciseView(e, e.pref?.favorite ?? false)),
    };
  },
});

// ── one exercise ──────────────────────────────────────────────────────────────

const exerciseId = exerciseSchema.shape.id.describe('A catalogue id (cat-…) or one of your own (a UUID), from find_exercises.');

/** What a workout started now would have for this exercise by its rule; null without one that fits. */
async function nextOf(tx: BaseTx, entry: LibraryEntry) {
  const a = addedExercise(entry, tx.uuid());
  const sets = Array.from({ length: a.setCount }, () => ({ id: tx.uuid(), type: 'main' as const, values: a.defaults, restSec: a.restSec, note: '', doneAt: null, templateSetId: null, turn: null }));
  const [e] = await ruled(tx, tx.now, entry, [{ ...a, templateExerciseId: null, supersetId: null, progression: null, sets }]);
  return e!.progression ? { step: e!.progression, why: progressionStepWhy(e!.progression, e!.metrics), sets: e!.sets.map((s) => ({ type: s.type, values: s.values as Record<string, number>, restSec: s.restSec })) } : null;
}

export const getExercise = defineCommand({
  name: 'get_exercise',
  title: 'Get an exercise',
  description:
    "One exercise in full (also a deleted one of yours, for old workouts): what it works, its columns and set types, its description, your settings for it (favourite, pinned note, the unit each column shows in, rest after each set, its progression rule and its timer; with their `version` for set_exercise_preference; an exercise you add to a template or workout starts with these units and this rest unless you send `display` or a set's `restSec` yourself, as on the phone), `next`: the sets its progression rule would give a workout started now, and what the rule does (null without a rule), and a summary of your history with it: sessions, sets, reps, volume, medals and best progress value (SI; e1rm = estimated one-rep max in kg).",
  ...reads,
  scopes: ['read'],
  input: z.strictObject({ exerciseId }),
  output: z.object({
    exercise: exerciseOut.extend({ description: z.string() }),
    preference: z.object({ favorite: z.boolean(), note: z.string(), units: z.record(z.string(), z.string()), restSec: z.number().nullable(), progression: progressionSchema.nullable(), timerId: z.string().nullable(), version: z.string().nullable() }),
    next: z.object({ step: z.string(), why: z.string(), sets: z.array(z.object({ type: z.string(), values: z.record(z.string(), z.number()), restSec: z.number().nullable() })) }).nullable(),
    history: z.unknown(),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run(input, tx) {
    const entry = await entryOf(tx, input.exerciseId, ['exerciseId']);
    const pref = entry.pref;
    const workouts = await workoutsWhere(tx, { exerciseId: input.exerciseId, finishedOnly: true });
    const bodyMassKg = (await latestWeighIn(tx))?.massKg ?? null;
    const history = summarizeExercise(
      input.exerciseId,
      workouts.map((w) => w.value),
      { metrics: entry.exercise.metrics, bodyFraction: entry.exercise.bodyFraction },
      bodyMassKg,
      await countedFor(tx),
    );
    return {
      exercise: { ...exerciseView(entry, pref?.favorite ?? false), description: entry.exercise.description },
      preference: {
        favorite: pref?.favorite ?? false,
        note: pref?.note ?? '',
        units: usableUnits(pref?.units ?? {}, entry.exercise.metrics),
        restSec: pref?.restSec ?? null,
        progression: pref?.progression ?? null,
        timerId: pref?.timerId ?? null,
        version: entry.prefVersion ?? null,
      },
      next: await nextOf(tx, entry),
      history,
    };
  },
});

export const getExerciseHistory = defineCommand({
  name: 'get_exercise_history',
  title: 'Get exercise history',
  description:
    'Your finished workouts with this exercise, newest first: every set of it (values SI, type, when done) and the medals they earned. `series` holds, per chartable measure (best set, e1rm, volume…), your current, best and top three values over all your history. Page back with `before` = the oldest startedAt you got.',
  ...reads,
  scopes: ['read'],
  input: z.strictObject({
    exerciseId,
    limit: z.number().int().min(1).max(100).default(20),
    before: z.iso.datetime({ offset: true }).optional().describe('Only workouts started before this time.'),
  }),
  output: z.object({ sessions: z.array(z.unknown()), more: z.boolean(), series: z.array(z.unknown()) }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run(input, tx) {
    const entry = await entryOf(tx, input.exerciseId, ['exerciseId']);
    const bodyMassKg = (await latestWeighIn(tx))?.massKg ?? null;
    const all = (await workoutsWhere(tx, { exerciseId: input.exerciseId, finishedOnly: true })).map((w) => w.value);
    const page = (input.before ? all.filter((w) => Date.parse(w.startedAt) < Date.parse(input.before!)) : all).slice(0, input.limit + 1);
    const facts = { metrics: entry.exercise.metrics, bodyFraction: entry.exercise.bodyFraction };
    const series = exerciseSeries(all, input.exerciseId, () => facts, bodyMassKg, await countedFor(tx));
    return {
      sessions: page.slice(0, input.limit).map((w) => ({
        workoutId: w.id,
        workoutName: w.name,
        startedAt: w.startedAt,
        bodyMassKg: w.bodyMassKg,
        exercises: w.exercises
          .filter((e) => e.exerciseId === input.exerciseId)
          .map((e) => ({ id: e.id, note: e.note, sets: e.sets.map((s) => ({ id: s.id, type: s.type, values: s.values, restSec: s.restSec, note: s.note, doneAt: s.doneAt })) })),
        records: w.records.filter((r) => r.exerciseId === input.exerciseId),
      })),
      more: page.length > input.limit,
      series,
    };
  },
});

// ── your own exercises ────────────────────────────────────────────────────────

const customMetric = z.enum(CUSTOM_METRICS);

const ownFields = {
  name: textInput('exercises', 'name', { trim: true }).describe('Its name. Spaces at either end are removed.'),
  aliases: z.array(textInput('exercise_aliases', 'alias', { trim: true })).max(ALIASES_MAX).describe('Other names people use for it. Spaces at either end are removed.'),
  muscles: muscleAllocationSchema.describe(
    'How the work splits over muscles: [{slug, share}] with ids from get_reference (a muscle or a whole group), each share > 0, summing to 1. Stats and the body map use exactly these shares.',
  ),
  bodyFraction: numberInput('exercises', 'body_fraction').describe('How much of your body weight each rep lifts: 0 for a barbell or machine, about 0.65 for a push-up, 1 for a pull-up or dip.'),
  metrics: z
    .array(customMetric)
    .min(1)
    .max(EXERCISE_METRICS_MAX)
    .describe(
      "Columns each set records, from get_reference's customExerciseMetrics. `load` is the weight; on a move that lifts the body it is stored as added weight. `assistance` only on a move that lifts the body.",
    ),
  oneSideAtATime: z.boolean().describe('Offer left and right sets (one arm or leg at a time).'),
  equipment: z.array(equipmentIdSchema).max(EQUIPMENT.length).describe('Equipment it needs, ids from get_reference, each once.'),
  movementPattern: movementPatternSchema,
  defaultSetCount: numberInput('exercises', 'default_set_count', { int: true }).describe('Sets a new entry of it starts with.'),
  defaults: z
    .partialRecord(customMetric, z.number().finite().min(0))
    .describe('Values a new set starts with, SI, keyed like `metrics`. This is the whole list, on an update too: columns left out start with the app default (10 reps, no added weight, a 30 s hold), as in the app\'s own form.'),
  description: textInput('exercises', 'description').describe('How to do it. Spaces at either end are removed.'),
  categories: z
    .array(categoryIdSchema)
    .max(CATEGORIES.length)
    .describe('Categories, ids from get_reference, each once. Left out: worked out from its columns, as the phone does.'),
};

/** A user-made exercise document from the agent's choices, as the phone's form makes one. */
function ownExercise(input: { [K in Exclude<keyof typeof ownFields, 'categories'>]: z.output<(typeof ownFields)[K]> } & { categories?: z.output<typeof ownFields.categories> }, old: CustomExercise | null, id: string, now: string): CustomExercise {
  const lifted = input.bodyFraction > 0;
  input.metrics.forEach((m, i) => {
    if (m === 'assistance' && !lifted)
      throw new CommandError('invalid', 'Assistance only applies to a move that lifts your body (bodyFraction > 0).', { path: ['metrics', i] });
    if (input.metrics.indexOf(m) !== i) throw new CommandError('invalid', `${m} is listed twice`, { path: ['metrics', i] });
  });
  input.equipment.forEach((e, i) => {
    if (input.equipment.indexOf(e) !== i) throw new CommandError('invalid', `${e} is listed twice`, { path: ['equipment', i] });
  });
  input.categories?.forEach((c, i) => {
    if (input.categories!.indexOf(c) !== i) throw new CommandError('invalid', `${c} is listed twice`, { path: ['categories', i] });
  });
  for (const m of Object.keys(input.defaults))
    if (!input.metrics.includes(m as (typeof CUSTOM_METRICS)[number]))
      throw new CommandError('invalid', `A starting value for ${m}, which isn't one of the columns`, { path: ['defaults', m] });
  // Columns, categories and starting values exactly as the phone's form works them out.
  const cols = columnsFromPick({ metrics: input.metrics, body: bodyShareOf(input.bodyFraction) });
  const stored = (m: (typeof CUSTOM_METRICS)[number]): MetricId => (m === 'load' && lifted ? 'added_load' : m);
  // Keep the agent's column order: the phone shows them in this order.
  const metrics = input.metrics.map(stored);
  const defaults: Partial<Record<MetricId, number>> = {};
  for (const m of metrics) if (cols.defaults[m] != null) defaults[m] = cols.defaults[m];
  for (const [m, v] of Object.entries(input.defaults)) defaults[stored(m as (typeof CUSTOM_METRICS)[number])] = v;
  return customExerciseSchema.parse({
    ...(old ?? {}),
    id,
    name: input.name,
    aliases: input.aliases,
    muscles: input.muscles,
    bodyFraction: input.bodyFraction,
    categories: input.categories ?? cols.categories,
    equipment: input.equipment,
    movementPattern: input.movementPattern,
    metrics,
    setTypes: structuralSetTypes(input.oneSideAtATime),
    defaultSetCount: input.defaultSetCount,
    defaults,
    description: input.description.trim(),
    updatedAt: now,
  });
}

/** Your own exercise as create_exercise and update_exercise take it (the form's fields). */
export const ownExerciseFields = (x: CustomExercise) => ({
  name: x.name,
  aliases: x.aliases,
  muscles: x.muscles,
  bodyFraction: x.bodyFraction,
  metrics: x.metrics.filter((m): m is (typeof CUSTOM_METRICS)[number] | 'added_load' => (CUSTOM_METRICS as readonly string[]).includes(m) || m === 'added_load').map((m) => (m === 'added_load' ? 'load' : m)) as (typeof CUSTOM_METRICS)[number][],
  oneSideAtATime: x.setTypes.includes('left'),
  equipment: x.equipment,
  movementPattern: x.movementPattern,
  defaultSetCount: x.defaultSetCount,
  defaults: Object.fromEntries(Object.entries(x.defaults).map(([m, v]) => [m === 'added_load' ? 'load' : m, v])) as Partial<Record<(typeof CUSTOM_METRICS)[number], number>>,
  description: x.description,
  categories: x.categories,
});
const fieldsOf = ownExerciseFields;

/**
 * Another person's exercise copied as one of yours (S9), as the create_exercise to send under
 * `changeId`, with the id and set types it makes. create_exercise mints the exercise's id first
 * (`tx.uuid()`, the change's first id), so a later command in the same group can name it before
 * either has run.
 */
export const adoptedExercise = (source: CustomExercise, changeId: string) => ({
  command: { name: 'create_exercise' as const, input: { ...ownExerciseFields(source), forkedFromId: source.forkedFromId ?? null }, changeId },
  id: commandUuid(changeId, 1),
  setTypes: structuralSetTypes(source.setTypes.includes('left')),
});

const writeOut = z.object({ exercise: exerciseOut.extend({ description: z.string() }), notices: z.array(noticeSchema) });
const ownView = (x: CustomExercise, version: string) => ({ ...exerciseView({ exercise: x, own: true, deleted: false, version }, false), description: x.description });
type WriteOut = z.input<typeof writeOut>;
const storedExercise = async (out: WriteOut, tx: BaseTx): Promise<WriteOut> => {
  const e = (await tx.aggregateEntry('exercise', { id: out.exercise.id }))!;
  return { ...out, exercise: ownView(e.value as CustomExercise, String(e.root.version)) };
};

/** O4 unchanged: your own exercises keep a name another has, with a notice. */
async function sameNameNotice(tx: BaseTx, name: string, own?: string) {
  // Rows by name, not the whole library: the phone runs this too, and the catalogue is large.
  const named = [...(await tx.select('exercises', { name, archived_at: null })), ...(await tx.select('exercises', { owner_id: CATALOGUE_ACCOUNT, name, archived_at: null }))];
  const clash = named.find((e) => e.id !== own);
  if (clash)
    tx.notice({
      code: 'same_name',
      message: `${clash.owner_id !== CATALOGUE_ACCOUNT ? 'Your exercise' : 'The catalogue exercise'} ${clash.id} is also called "${clash.name}". Both are kept.`,
      path: ['name'],
    });
}

/** One of your own live exercises to change, under the version an agent read. */
async function ownToChange(tx: BaseTx, id: string, version: string | undefined): Promise<CustomExercise> {
  const e = await tx.aggregateEntry('exercise', { id });
  if (!e || e.root.archived_at != null) throw new CommandError('not_found', `No exercise of yours with id ${id}`, { path: ['exerciseId'], entity: 'exercise', id });
  await checkVersion(tx, 'exercises', { id }, version, 'exercise');
  return { ...e.value, updatedAt: e.value.updatedAt ?? tx.now } as CustomExercise;
}

export const createExercise = defineCommand({
  name: 'create_exercise',
  title: 'Create an exercise',
  description:
    'Makes one of your own exercises, for a move the catalogue lacks (search with find_exercises first). You decide what it works (muscle shares), its columns and how much body weight it lifts. Categories are worked out from the columns as the phone does. Returns its id for templates and workouts.',
  ...writes,
  scopes: ['write:exercises'],
  input: z.strictObject({
    ...ownFields,
    forkedFromId: exerciseSchema.shape.id.nullable().default(null).describe('The exercise it was copied from (a catalogue one, or a friend\'s), if any.'),
    aliases: ownFields.aliases.default([]),
    equipment: ownFields.equipment.default([]),
    movementPattern: ownFields.movementPattern.default('other'),
    defaultSetCount: ownFields.defaultSetCount.default(3),
    defaults: ownFields.defaults.default({}),
    description: ownFields.description.default(''),
    categories: ownFields.categories.optional(),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: writeOut,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  async run(input, tx) {
    // The change's first id is the exercise's (adoptedExercise names it before the command runs).
    const id = tx.uuid();
    const doc = { ...ownExercise(input, null, id, tx.now), forkedFromId: input.forkedFromId };
    await sameNameNotice(tx, doc.name);
    await tx.put('exercise', null, doc);
    return { exercise: ownView(doc, tx.newVersion()), notices: [] };
  },
  stored: storedExercise,
});

export const updateExercise = defineCommand({
  name: 'update_exercise',
  title: 'Change an exercise',
  description:
    "Changes one of your own exercises (catalogue exercises can't be changed; make your own instead). Send only what changes; what you leave out stays exactly as it is. Past workouts keep the name and columns they were logged with; muscles and body fraction apply to all of them, so stats and medals use the new values.",
  ...writes,
  scopes: ['write:exercises'],
  input: z.strictObject({
    exerciseId: z.uuid().describe('One of your own exercises.'),
    version: optionalVersionSchema,
    name: ownFields.name.optional(),
    aliases: ownFields.aliases.optional(),
    muscles: ownFields.muscles.optional(),
    bodyFraction: ownFields.bodyFraction.optional(),
    metrics: ownFields.metrics.optional(),
    oneSideAtATime: ownFields.oneSideAtATime.optional(),
    equipment: ownFields.equipment.optional(),
    movementPattern: ownFields.movementPattern.optional(),
    defaultSetCount: ownFields.defaultSetCount.optional(),
    defaults: ownFields.defaults.optional(),
    description: ownFields.description.optional(),
    categories: ownFields.categories.optional(),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: writeOut,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  async run(input, tx) {
    const cur = await ownToChange(tx, input.exerciseId, input.version);
    const old = cur;
    const was = fieldsOf(old);
    const pick = <K extends keyof typeof was>(k: K) => (input[k] === undefined ? was[k] : input[k]) as (typeof was)[K];
    const metrics = pick('metrics');
    // Starting values for columns that are gone go with them.
    const defaults = input.defaults ?? Object.fromEntries(Object.entries(was.defaults).filter(([m]) => metrics.includes(m as (typeof metrics)[number])));
    // The form's rules and what it works out (categories, added weight), from the fields it has.
    const formed = ownExercise(
      {
        name: pick('name'),
        aliases: pick('aliases'),
        muscles: pick('muscles'),
        bodyFraction: pick('bodyFraction'),
        metrics,
        oneSideAtATime: pick('oneSideAtATime'),
        equipment: pick('equipment'),
        movementPattern: pick('movementPattern'),
        defaultSetCount: pick('defaultSetCount'),
        defaults,
        description: pick('description'),
      },
      old,
      cur.id,
      tx.now,
    );
    // Only what was sent changes. What it doesn't touch stays exactly as stored, including what
    // the form has no field for (a copied catalogue move's other columns, set types and values).
    const columnsChange = input.metrics !== undefined || (old.bodyFraction > 0) !== (formed.bodyFraction > 0);
    const notForm = (m: MetricId) => !(CUSTOM_METRICS as readonly string[]).includes(m) && m !== 'added_load';
    const extra = old.metrics.filter(notForm);
    const extraDefaults = Object.fromEntries(Object.entries(old.defaults).filter(([m]) => notForm(m as MetricId)));
    const doc = customExerciseSchema.parse({
      ...formed,
      metrics: columnsChange ? [...formed.metrics, ...extra] : old.metrics,
      categories: input.categories ?? (columnsChange ? formed.categories : old.categories),
      defaults: columnsChange || input.defaults !== undefined ? { ...extraDefaults, ...formed.defaults } : old.defaults,
      setTypes: input.oneSideAtATime === undefined ? old.setTypes : structuralSetTypes(input.oneSideAtATime),
    });
    if (input.name !== undefined) await sameNameNotice(tx, doc.name, cur.id);
    await tx.put('exercise', cur, doc);
    // Units saved for columns it no longer has go with them, in the same change (ADR 0031).
    const pref = columnsChange || input.oneSideAtATime !== undefined ? await tx.aggregate('exercise_preference', { exercise_id: cur.id }) : null;
    // So does a progression rule that no longer fits, and a notice says so.
    const rule = pref?.progression ?? null;
    const misfit = rule && progressionProblem(rule, { name: doc.name, metrics: doc.metrics, setTypes: offeredSetTypes(doc) });
    if (misfit) tx.notice({ code: 'progression_removed', message: `Its progression rule no longer fits and was removed: ${misfit.message}.`, path: ['metrics'] });
    if (pref) await tx.put('exercise_preference', pref, { ...pref, units: usableUnits(pref.units, doc.metrics), progression: misfit ? null : rule });
    return { exercise: ownView(doc, tx.newVersion()), notices: [] };
  },
  stored: storedExercise,
});

export const deleteExercise = defineCommand({
  name: 'delete_exercise',
  title: 'Delete an exercise',
  description:
    "Deletes one of your own exercises. Past workouts keep it and its stats. Templates that plan it keep it too; a notice names them. It can't be added anywhere new. undo_change brings it back.",
  ...writes,
  scopes: ['write:exercises'],
  input: z.strictObject({ exerciseId: z.uuid(), version: optionalVersionSchema, idempotencyKey: idempotencyKeySchema }),
  output: z.object({ deleted: z.object({ id: z.string(), name: z.string() }), notices: z.array(noticeSchema) }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
  async run(input, tx) {
    const cur = await ownToChange(tx, input.exerciseId, input.version);
    const routines = await tx.aggregates('routine', { archived_at: null, ended_at: null });
    const using = new Set((await tx.select('template_exercises', { exercise_id: cur.id })).map((e) => e.template_id));
    for (const t of await tx.select('templates', { archived_at: null }, [['name', 'asc']])) {
      if (!using.has(t.id)) continue;
      const usedBy = routines.filter((r) => routineTemplateIds(r).includes(t.id)).map((r) => `"${r.name}"`);
      tx.notice({
        code: 'used_by_template',
        message: `Template "${t.name}" (${t.id}) still plans it${usedBy.length ? `, and routine ${usedBy.join(', ')} uses that template` : ''}.`,
      });
    }
    tx.update('exercises', { id: cur.id }, { archived_at: tx.now, updated_at: tx.now });
    return { deleted: { id: cur.id, name: cur.name }, notices: [] };
  },
});

export const restoreExercise = defineCommand({
  name: 'restore_exercise',
  title: 'Restore a deleted exercise',
  description: 'Brings one of your own deleted exercises back.',
  actors: ['app'],
  runsOn: 'both',
  scopes: ['write:exercises'],
  input: z.strictObject({ exerciseId: z.uuid() }),
  output: z.object({ notices: z.array(noticeSchema) }),
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  async run(input, tx) {
    const e = await tx.get('exercises', { id: input.exerciseId });
    if (!e) throw new CommandError('not_found', `No exercise of yours with id ${input.exerciseId}`, { path: ['exerciseId'], entity: 'exercise', id: input.exerciseId });
    if (e.archived_at != null) tx.update('exercises', { id: e.id }, { archived_at: null, updated_at: tx.now });
    return { notices: [] };
  },
});

const preferenceView = (p: ExercisePref, metrics: readonly MetricId[], version: string) => ({ exerciseId: p.exerciseId, favorite: p.favorite, note: p.note, units: usableUnits(p.units, metrics), restSec: p.restSec, progression: p.progression, timerId: p.timerId, version });

export const setExercisePreference = defineCommand({
  name: 'set_exercise_preference',
  title: 'Set exercise settings',
  description:
    "Your settings for any exercise (catalogue or your own): favourite, pinned note (shown on it in every workout), the unit each column starts in, the rest after each set when it is added to a workout or template, its progression rule (what it goes for next, from what was done last time, in every workout whatever the template says) and the timer its sets are timed with. Send only what changes. `version` is the preference's version from get_exercise; null when it has none yet.",
  ...writes,
  scopes: ['write:exercises'],
  input: z.strictObject({
    exerciseId,
    version: versionSchema.nullable().optional().describe("The preference's `version` from get_exercise, or null when it has none yet. Agents must send it."),
    favorite: z.boolean().optional(),
    note: textInput('exercise_preferences', 'note').optional(),
    units: z
      .partialRecord(metricIdSchema, z.string())
      .optional()
      .describe('Unit per column, e.g. {"load":"lb"}: display only, values stay SI. When sent, this is the whole map; a column left out shows the user\'s own unit. Units per metric: get_reference.'),
    restSec: numberInput('exercise_preferences', 'rest_s', { int: true }).nullable().optional().describe('Rest after each set, in seconds, when the exercise is added. Null = none.'),
    progression: progressionSchema
      .nullable()
      .optional()
      .describe(
        "The rule, whole (null removes it). Its kinds, as the app names them: Double progression (a range, then load), Linear progression (from = to, load every time), Rep/Time/… progression (`to` null), Capped progression (a range, `loadStepKg` null). `climb` is the column that goes up: from `from` by `step` each time until every working set reaches `to`; then the weight goes up by `loadStepKg` and the climb starts at `from` again. Weight every time: from = to. Only more reps or time: loadStepKg null. After `missLimit` workouts in a row under `from` at one weight, `deloadPercent` lighter (null both = never). `sets`: the sets it sets up, in order: working sets (main, left, right, failure) follow the rule; a warm-up, drop set or cool-down takes `loadPercent` of the working weight and its own `climb`; empty = the template's sets. SI units: 5 lb = 2.26796185 kg.",
      ),
    timerId: z.uuid().nullable().optional().describe('The timer (list_timers) its sets are timed with. Null = none.'),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: z.object({
    preference: z.object({ exerciseId: z.string(), favorite: z.boolean(), note: z.string(), units: z.record(z.string(), z.string()), restSec: z.number().nullable(), progression: progressionSchema.nullable(), timerId: z.string().nullable(), version: z.string() }),
    notices: z.array(noticeSchema),
  }),
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  async run(input, tx) {
    const entry = await entryOf(tx, input.exerciseId, ['exerciseId']);
    if (entry.deleted) throw new CommandError('not_found', `Exercise ${input.exerciseId} was deleted`, { path: ['exerciseId'], entity: 'exercise', id: input.exerciseId });
    const current = entry.pref ?? null;
    if (input.version === undefined && tx.actor.kind === 'agent') throw new CommandError('invalid', 'version: send the version you read (null when there is none yet)', { path: ['version'] });
    if (input.version !== undefined && (entry.prefVersion ?? null) !== input.version) {
      throw new CommandError(
        'stale',
        current ? `Your preference for this exercise changed since ${input.version ?? 'none'}. Read it again with get_exercise.` : 'This exercise has no preference yet: send version null.',
        { entity: 'exercise_pref', id: input.exerciseId, version: entry.prefVersion ?? null, path: ['version'] },
      );
    }
    for (const [m, u] of Object.entries(input.units ?? {}) as [MetricId, string][]) {
      if (!entry.exercise.metrics.includes(m)) throw new CommandError('invalid', `${entry.exercise.name} has no ${m} column`, { path: ['units', m] });
      const choices = unitChoicesFor(m);
      if (!choices.includes(u)) throw new CommandError('invalid', `${u} is not a unit for ${m}. Use one of: ${choices.join(', ') || 'none (one unit only)'}`, { path: ['units', m] });
    }
    if (input.progression) {
      const problem = progressionProblem(input.progression, { name: entry.exercise.name, metrics: entry.exercise.metrics, setTypes: offeredSetTypes(entry.exercise) });
      if (problem) throw new CommandError('invalid', problem.message, { path: ['progression', ...problem.path] });
    }
    if (input.timerId && !(await tx.get('timer_presets', { id: input.timerId })))
      throw new CommandError('not_found', `No timer with id ${input.timerId}. Use list_timers for their ids.`, { path: ['timerId'], entity: 'timer', id: input.timerId });
    const doc = exercisePrefSchema.parse({
      exerciseId: input.exerciseId,
      favorite: input.favorite ?? current?.favorite ?? false,
      note: input.note ?? current?.note ?? '',
      units: input.units ?? current?.units ?? {},
      restSec: input.restSec !== undefined ? input.restSec : (current?.restSec ?? null),
      progression: input.progression !== undefined ? input.progression : (current?.progression ?? null),
      timerId: input.timerId !== undefined ? input.timerId : (current?.timerId ?? null),
    });
    await tx.put('exercise_preference', current, doc);
    return {
      preference: preferenceView(doc, entry.exercise.metrics, tx.newVersion()),
      notices: [],
    };
  },
  async stored(out, tx) {
    const e = await entryOf(tx, out.preference.exerciseId, ['exerciseId']);
    return { ...out, preference: preferenceView(e.pref!, e.exercise.metrics, e.prefVersion!) };
  },
});

export const EXERCISE_COMMANDS = [getReference, findExercises, getExercise, getExerciseHistory, createExercise, updateExercise, deleteExercise, restoreExercise, setExercisePreference];
