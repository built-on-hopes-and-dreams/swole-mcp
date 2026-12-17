/**
 * Exercise commands: look up the catalogue and your own exercises, read an exercise's history,
 * make and change your own, and keep favourites and notes. The search here is literal on
 * purpose: words are matched as typed against names and aliases, and the agent decides what to
 * search for (a synonym, another word, a muscle or pattern filter). No ranking rules live here.
 */
import { z } from 'zod';
import { summarizeExercise } from '../exercise-stats.ts';
import {
  CATEGORIES,
  CUSTOM_METRICS,
  EQUIPMENT,
  MAX_DEFAULT_SET_COUNT,
  MOVEMENT_PATTERNS,
  bodyShareOf,
  categoryIdSchema,
  columnsFromPick,
  customExerciseSchema,
  equipmentIdSchema,
  exercisePrefSchema,
  usableUnits,
  mainMuscleGroup,
  movementPatternSchema,
  structuralSetTypes,
  unitChoicesFor,
  type CustomExercise,
  type Exercise,
} from '../exercises.ts';
import { METRICS, type MetricId } from '../metrics.ts';
import { MUSCLE_TREE, isMuscleShareSlug, leavesOfShareSlug, type MuscleTreeNode } from '../muscles/taxonomy.ts';
import { muscleAllocationSchema } from '../muscles/types.ts';
import { exerciseSeries } from '../performance.ts';
import { SET_TYPES } from '../set-types.ts';
import { QUANTITIES } from '../units.ts';
import { REST_MAX_SEC, metricIdSchema } from '../workout.ts';
import { routineTemplateIds } from '../routines.ts';
import { CommandError, defineCommand, idempotencyKeySchema, live, noticeSchema, sameVersion, versionSchema, type CommandContext } from './define.ts';
import { loadLibrary, offeredSetTypes, type LibraryEntry } from './plan.ts';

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

function exerciseView(e: LibraryEntry, version: string | null, favorite: boolean) {
  const x = e.exercise;
  return {
    id: x.id,
    version: e.own ? version : null,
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

/** The library entry for an id, with its version when it's your own. */
async function entryOf(ctx: CommandContext, exerciseId: string, path: (string | number)[]) {
  const own = await ctx.get('exercise', exerciseId, { withDeleted: true });
  if (own) return { entry: { exercise: own.doc as Exercise, own: true, deleted: own.deleted } satisfies LibraryEntry, version: own.version };
  const cat = (await ctx.catalog()).find((e) => e.id === exerciseId);
  if (cat) return { entry: { exercise: cat, own: false, deleted: false } satisfies LibraryEntry, version: null };
  throw new CommandError('not_found', `No exercise with id ${exerciseId}. Use find_exercises to get ids.`, { path, entity: 'exercise', id: exerciseId });
}

// ── reference ─────────────────────────────────────────────────────────────────

const treeOut = (nodes: readonly MuscleTreeNode[]): unknown[] => nodes.map((n) => ({ id: n.id, label: n.label, kind: n.kind, children: treeOut(n.children) }));

export const getReference = defineCommand({
  name: 'get_reference',
  title: 'Get the vocabularies',
  description:
    'Every id the other tools accept: muscles (a tree of groups and muscles; filter or allocate by any of them), equipment, categories, movement patterns, set types, metrics (columns) with their SI unit and display units, and which columns a user-made exercise may have. Read it once before searching by muscle or making an exercise.',
  scopes: ['read'],
  input: z.strictObject({}),
  output: z.object({
    muscles: z.array(z.unknown()),
    equipment: z.array(z.object({ id: z.string(), label: z.string() })),
    categories: z.array(z.object({ id: z.string(), label: z.string() })),
    movementPatterns: z.array(z.object({ id: z.string(), label: z.string() })),
    setTypes: z.array(z.object({ id: z.string(), label: z.string(), counts: z.boolean(), detail: z.string() })),
    metrics: z.array(z.object({ id: z.string(), label: z.string(), siUnit: z.string(), displayUnits: z.array(z.string()), better: z.string() })),
    customExerciseMetrics: z.array(z.string()),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run() {
    return {
      muscles: treeOut(MUSCLE_TREE),
      equipment: EQUIPMENT.map(({ id, label }) => ({ id, label })),
      categories: CATEGORIES.map(({ id, label }) => ({ id, label })),
      movementPatterns: MOVEMENT_PATTERNS.map(({ id, label }) => ({ id, label })),
      setTypes: SET_TYPES.map(({ id, label, counts, detail }) => ({ id, label, counts, detail })),
      metrics: METRICS.map((m) => {
        const q = m.quantity === 'count' ? null : QUANTITIES.find((x) => x.id === m.quantity)!;
        return { id: m.id, label: m.label, siUnit: q ? q.si : 'count', displayUnits: q ? [...q.units] : [], better: m.better };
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
  async run(input, ctx) {
    const [library, own] = await Promise.all([loadLibrary(ctx), ctx.list('exercise')]);
    const versions = new Map(own.map((e) => [e.id, e.version]));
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
        .map((e) => exerciseView(e, versions.get(e.exercise.id) ?? null, e.pref?.favorite ?? false)),
    };
  },
});

// ── one exercise ──────────────────────────────────────────────────────────────

const exerciseId = z.string().min(1).max(80).describe('A catalogue id (cat-…) or one of your own (a UUID), from find_exercises.');

export const getExercise = defineCommand({
  name: 'get_exercise',
  title: 'Get an exercise',
  description:
    "One exercise in full (also a deleted one of yours, for old workouts): what it works, its columns and set types, its description, your settings for it (favourite, pinned note, the unit each column shows in, rest after each set; with their `version` for set_exercise_preference; an exercise you add to a template or workout starts with these units and this rest unless you send `display` or a set's `restSec` yourself, as on the phone), and a summary of your history with it: sessions, sets, reps, volume, medals and best progress value (SI; e1rm = estimated one-rep max in kg).",
  scopes: ['read'],
  input: z.strictObject({ exerciseId }),
  output: z.object({
    exercise: exerciseOut.extend({ description: z.string() }),
    preference: z.object({ favorite: z.boolean(), note: z.string(), units: z.record(z.string(), z.string()), restSec: z.number().nullable(), version: z.string().nullable() }),
    history: z.unknown(),
  }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run(input, ctx) {
    const { entry, version } = await entryOf(ctx, input.exerciseId, ['exerciseId']);
    const pref = await ctx.get('exercise_pref', input.exerciseId);
    const workouts = await ctx.workouts({ exerciseId: input.exerciseId, finishedOnly: true, limit: null });
    const profile = await ctx.profile();
    const history = summarizeExercise(
      input.exerciseId,
      workouts.map((w) => w.doc),
      { metrics: entry.exercise.metrics, bodyFraction: entry.exercise.bodyFraction },
      profile.bodyMassKg,
    );
    return {
      exercise: { ...exerciseView(entry, version, pref?.doc.favorite ?? false), description: entry.exercise.description },
      preference: {
        favorite: pref?.doc.favorite ?? false,
        note: pref?.doc.note ?? '',
        units: usableUnits(pref?.doc.units ?? {}, entry.exercise.metrics),
        restSec: pref?.doc.restSec ?? null,
        version: pref?.version ?? null,
      },
      history,
    };
  },
});

export const getExerciseHistory = defineCommand({
  name: 'get_exercise_history',
  title: 'Get exercise history',
  description:
    'Your finished workouts with this exercise, newest first: every set of it (values SI, type, when done) and the medals they earned. `series` holds, per chartable measure (best set, e1rm, volume…), your current, best and top three values over all your history. Page back with `before` = the oldest startedAt you got.',
  scopes: ['read'],
  input: z.strictObject({
    exerciseId,
    limit: z.number().int().min(1).max(100).default(20),
    before: z.iso.datetime({ offset: true }).optional().describe('Only workouts started before this time.'),
  }),
  output: z.object({ sessions: z.array(z.unknown()), more: z.boolean(), series: z.array(z.unknown()) }),
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  async run(input, ctx) {
    const { entry } = await entryOf(ctx, input.exerciseId, ['exerciseId']);
    const profile = await ctx.profile();
    const all = await ctx.workouts({ exerciseId: input.exerciseId, finishedOnly: true, limit: null });
    const page = (input.before ? all.filter((w) => w.doc.startedAt < input.before!) : all).slice(0, input.limit + 1);
    const facts = { metrics: entry.exercise.metrics, bodyFraction: entry.exercise.bodyFraction };
    const series = exerciseSeries(
      all.map((w) => w.doc),
      input.exerciseId,
      () => facts,
      profile.bodyMassKg,
    );
    return {
      sessions: page.slice(0, input.limit).map((w) => ({
        workoutId: w.id,
        workoutName: w.doc.name,
        startedAt: w.doc.startedAt,
        bodyMassKg: w.doc.bodyMassKg,
        exercises: w.doc.exercises
          .filter((e) => e.exerciseId === input.exerciseId)
          .map((e) => ({ id: e.id, note: e.note, sets: e.sets.map((s) => ({ id: s.id, type: s.type, values: s.values, restSec: s.restSec, note: s.note, doneAt: s.doneAt })) })),
        records: w.doc.records.filter((r) => r.exerciseId === input.exerciseId),
      })),
      more: page.length > input.limit,
      series,
    };
  },
});

// ── your own exercises ────────────────────────────────────────────────────────

const customMetric = z.enum(CUSTOM_METRICS);

const ownFields = {
  name: z.string().trim().min(1).max(80).describe('Its name. Spaces at either end are removed.'),
  aliases: z.array(z.string().trim().min(1).max(80)).max(20).describe('Other names people use for it. Spaces at either end are removed.'),
  muscles: muscleAllocationSchema.describe(
    'How the work splits over muscles: [{slug, share}] with ids from get_reference (a muscle or a whole group), each share > 0, summing to 1. Stats and the body map use exactly these shares.',
  ),
  bodyFraction: z
    .number()
    .min(0)
    .max(1)
    .describe('How much of your body weight each rep lifts: 0 for a barbell or machine, about 0.65 for a push-up, 1 for a pull-up or dip.'),
  metrics: z
    .array(customMetric)
    .min(1)
    .max(6)
    .describe(
      "Columns each set records, from get_reference's customExerciseMetrics. `load` is the weight; on a move that lifts the body it is stored as added weight. `assistance` only on a move that lifts the body.",
    ),
  oneSideAtATime: z.boolean().describe('Offer left and right sets (one arm or leg at a time).'),
  equipment: z.array(equipmentIdSchema).max(EQUIPMENT.length).describe('Equipment it needs, ids from get_reference, each once.'),
  movementPattern: movementPatternSchema,
  defaultSetCount: z.number().int().min(1).max(MAX_DEFAULT_SET_COUNT).describe('Sets a new entry of it starts with.'),
  defaults: z
    .partialRecord(customMetric, z.number().finite().min(0))
    .describe('Values a new set starts with, SI, keyed like `metrics`. This is the whole list, on an update too: columns left out start with the app default (10 reps, no added weight, a 30 s hold), as in the app\'s own form.'),
  description: z.string().max(4000).describe('How to do it. Spaces at either end are removed.'),
};

/** A user-made exercise document from the agent's choices, as the phone's form makes one. */
function ownExercise(input: { [K in keyof typeof ownFields]: z.output<(typeof ownFields)[K]> }, old: CustomExercise | null, id: string, now: string): CustomExercise {
  const lifted = input.bodyFraction > 0;
  input.metrics.forEach((m, i) => {
    if (m === 'assistance' && !lifted)
      throw new CommandError('invalid', 'Assistance only applies to a move that lifts your body (bodyFraction > 0).', { path: ['metrics', i] });
    if (input.metrics.indexOf(m) !== i) throw new CommandError('invalid', `${m} is listed twice`, { path: ['metrics', i] });
  });
  input.equipment.forEach((e, i) => {
    if (input.equipment.indexOf(e) !== i) throw new CommandError('invalid', `${e} is listed twice`, { path: ['equipment', i] });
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
    categories: cols.categories,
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

const fieldsOf = (x: CustomExercise) => ({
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
});

const writeOut = z.object({ exercise: exerciseOut.extend({ description: z.string() }), notices: z.array(noticeSchema) });
const ownView = (x: CustomExercise, version: string) => ({ ...exerciseView({ exercise: x, own: true, deleted: false }, version, false), description: x.description });

async function sameNameNotice(ctx: CommandContext, name: string, own?: string) {
  const library = await loadLibrary(ctx);
  const clash = [...library.values()].find((e) => !e.deleted && e.exercise.id !== own && e.exercise.name === name);
  if (clash)
    ctx.notice({
      code: 'same_name',
      message: `${clash.own ? 'Your exercise' : 'The catalogue exercise'} ${clash.exercise.id} is also called "${clash.exercise.name}". Both are kept.`,
      path: ['name'],
    });
}

export const createExercise = defineCommand({
  name: 'create_exercise',
  title: 'Create an exercise',
  description:
    'Makes one of your own exercises, for a move the catalogue lacks (search with find_exercises first). You decide what it works (muscle shares), its columns and how much body weight it lifts. Categories are worked out from the columns as the phone does. Returns its id for templates and workouts.',
  scopes: ['write:exercises'],
  input: z.strictObject({
    ...ownFields,
    aliases: ownFields.aliases.default([]),
    equipment: ownFields.equipment.default([]),
    movementPattern: ownFields.movementPattern.default('other'),
    defaultSetCount: ownFields.defaultSetCount.default(3),
    defaults: ownFields.defaults.default({}),
    description: ownFields.description.default(''),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: writeOut,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  async run(input, ctx) {
    const doc = ownExercise(input, null, ctx.uuid(), ctx.now);
    await sameNameNotice(ctx, doc.name);
    ctx.put('exercise', doc, null);
    return { exercise: ownView(doc, ctx.now), notices: [] };
  },
});

export const updateExercise = defineCommand({
  name: 'update_exercise',
  title: 'Change an exercise',
  description:
    "Changes one of your own exercises (catalogue exercises can't be changed; make your own instead). Send only what changes; what you leave out stays exactly as it is. Past workouts keep the name and columns they were logged with; muscles and body fraction apply to all of them, so stats and medals use the new values.",
  scopes: ['write:exercises'],
  input: z.strictObject({
    exerciseId: z.uuid().describe('One of your own exercises.'),
    version: versionSchema,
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
    idempotencyKey: idempotencyKeySchema,
  }),
  output: writeOut,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  async run(input, ctx) {
    const cur = live(await ctx.get('exercise', input.exerciseId), 'exercise', input.exerciseId, ['exerciseId']);
    sameVersion(cur, input.version, 'exercise');
    const old = cur.doc;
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
      ctx.now,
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
      categories: columnsChange ? formed.categories : old.categories,
      defaults: columnsChange || input.defaults !== undefined ? { ...extraDefaults, ...formed.defaults } : old.defaults,
      setTypes: input.oneSideAtATime === undefined ? old.setTypes : structuralSetTypes(input.oneSideAtATime),
    });
    if (input.name !== undefined) await sameNameNotice(ctx, doc.name, cur.id);
    ctx.put('exercise', doc, cur.version);
    // Units saved for columns it no longer has go with them, in the same change (ADR 0031).
    if (columnsChange) {
      const pref = await ctx.get('exercise_pref', cur.id);
      if (pref) {
        const units = usableUnits(pref.doc.units, doc.metrics);
        if (Object.keys(units).length !== Object.keys(pref.doc.units).length) {
          ctx.put('exercise_pref', exercisePrefSchema.parse({ ...pref.doc, units, updatedAt: ctx.now }), pref.version);
        }
      }
    }
    return { exercise: ownView(doc, ctx.now), notices: [] };
  },
});

export const deleteExercise = defineCommand({
  name: 'delete_exercise',
  title: 'Delete an exercise',
  description:
    "Deletes one of your own exercises. Past workouts keep it and its stats. Templates that plan it keep it too; a notice names them. It can't be added anywhere new. undo_change brings it back.",
  scopes: ['write:exercises'],
  input: z.strictObject({ exerciseId: z.uuid(), version: versionSchema, idempotencyKey: idempotencyKeySchema }),
  output: z.object({ deleted: z.object({ id: z.string(), name: z.string() }), notices: z.array(noticeSchema) }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
  async run(input, ctx) {
    const cur = live(await ctx.get('exercise', input.exerciseId), 'exercise', input.exerciseId, ['exerciseId']);
    sameVersion(cur, input.version, 'exercise');
    const routines = await ctx.list('routine');
    for (const t of await ctx.list('template')) {
      if (!t.doc.exercises.some((e) => e.exerciseId === cur.id)) continue;
      const usedBy = routines.filter((r) => !r.doc.endedAt && routineTemplateIds(r.doc).includes(t.id)).map((r) => `"${r.doc.name}"`);
      ctx.notice({
        code: 'used_by_template',
        message: `Template "${t.doc.name}" (${t.id}) still plans it${usedBy.length ? `, and routine ${usedBy.join(', ')} uses that template` : ''}.`,
      });
    }
    ctx.remove('exercise', cur.id, cur.version);
    return { deleted: { id: cur.id, name: cur.doc.name }, notices: [] };
  },
});

export const setExercisePreference = defineCommand({
  name: 'set_exercise_preference',
  title: 'Set exercise settings',
  description:
    "Your settings for any exercise (catalogue or your own): favourite, pinned note (shown on it in every workout), the unit each column starts in and the rest after each set when it is added to a workout or template. Send only what changes. `version` is the preference's version from get_exercise; null when it has none yet.",
  scopes: ['write:exercises'],
  input: z.strictObject({
    exerciseId,
    version: versionSchema.nullable(),
    favorite: z.boolean().optional(),
    note: z.string().max(2000).optional(),
    units: z
      .partialRecord(metricIdSchema, z.string())
      .optional()
      .describe('Unit per column, e.g. {"load":"lb"}: display only, values stay SI. When sent, this is the whole map; a column left out shows the user\'s own unit. Units per metric: get_reference.'),
    restSec: z.number().int().min(0).max(REST_MAX_SEC).nullable().optional().describe('Rest after each set, in seconds, when the exercise is added. Null = none.'),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: z.object({
    preference: z.object({ exerciseId: z.string(), favorite: z.boolean(), note: z.string(), units: z.record(z.string(), z.string()), restSec: z.number().nullable(), version: z.string() }),
    notices: z.array(noticeSchema),
  }),
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  async run(input, ctx) {
    const { entry } = await entryOf(ctx, input.exerciseId, ['exerciseId']);
    if (entry.deleted) throw new CommandError('not_found', `Exercise ${input.exerciseId} was deleted`, { path: ['exerciseId'], entity: 'exercise', id: input.exerciseId });
    const cur = await ctx.get('exercise_pref', input.exerciseId, { withDeleted: true });
    const current = cur && !cur.deleted ? cur : null;
    if ((current?.version ?? null) !== input.version) {
      throw new CommandError(
        'stale',
        current ? `Your preference for this exercise changed since ${input.version ?? 'none'}. Read it again with get_exercise.` : 'This exercise has no preference yet: send version null.',
        { entity: 'exercise_pref', id: input.exerciseId, version: current?.version ?? null, path: ['version'] },
      );
    }
    for (const [m, u] of Object.entries(input.units ?? {}) as [MetricId, string][]) {
      if (!entry.exercise.metrics.includes(m)) throw new CommandError('invalid', `${entry.exercise.name} has no ${m} column`, { path: ['units', m] });
      const choices = unitChoicesFor(m);
      if (!choices.includes(u)) throw new CommandError('invalid', `${u} is not a unit for ${m}. Use one of: ${choices.join(', ') || 'none (one unit only)'}`, { path: ['units', m] });
    }
    const doc = exercisePrefSchema.parse({
      ...(current?.doc ?? { exerciseId: input.exerciseId }),
      favorite: input.favorite ?? current?.doc.favorite ?? false,
      note: input.note ?? current?.doc.note ?? '',
      units: input.units ?? current?.doc.units ?? {},
      restSec: input.restSec !== undefined ? input.restSec : (current?.doc.restSec ?? null),
      updatedAt: ctx.now,
    });
    // A deleted row is replaced in place: its stored version is what the write must match.
    ctx.put('exercise_pref', doc, cur ? cur.version : null);
    return { preference: { exerciseId: doc.exerciseId, favorite: doc.favorite, note: doc.note, units: usableUnits(doc.units, entry.exercise.metrics), restSec: doc.restSec, version: ctx.now }, notices: [] };
  },
});

export const EXERCISE_COMMANDS = [getReference, findExercises, getExercise, getExerciseHistory, createExercise, updateExercise, deleteExercise, setExercisePreference];
