/**
 * Everything a SwoleGPT account can hold (docs/features/swolegpt-import.md). These schemas are the union of what every
 * version of SwoleGPT checked before it saved: it had no other way to write, so a record that does not fit here was never
 * written by it, and stops the import. Nothing is loosened to let a record through and nothing extra is dropped unseen:
 * objects are strict, and each field has its outcome in OUTCOMES, or this file does not compile.
 *
 * SwoleGPT's database stores a missing field as null in places, so "missing" and null are the same here.
 */
import { MEASURED_KINDS, OLD_REGIONS, type MeasuredKind } from './vocabulary.js';
import { isMuscleShareSlug, NUTRIENT_IDS, WEEKDAYS, dateKeySchema, movementPatternSchema, type NutrientId } from '@swole/shared';
import { z } from 'zod';

const missing = <T extends z.ZodType>(s: T) => s.nullish();
const id = z.string();
const whole = z.number().int().nonnegative();
const kind = z.enum(Object.keys(MEASURED_KINDS) as [MeasuredKind, ...MeasuredKind[]]);

/** The five kinds of set, the same words in both apps. */
export const setTypeSchema = z.enum(['warmup', 'main', 'cooldown', 'left', 'right']);
const values = z.record(z.string(), z.number().nullable());
const metric = z.strictObject({ key: z.string(), kind, optional: missing(z.boolean()) });
const units = z.partialRecord(kind, z.string().min(1).nullable());
const muscles = z.array(z.strictObject({ slug: z.string().refine((s) => isMuscleShareSlug(s) || OLD_REGIONS.has(s), 'unknown muscle'), share: z.number().gt(0).lte(1) }));
const loadFraction = z.number().gt(0).lte(1);
/** Its own totals and records. Swole works them out again, so what they hold makes no difference. */
const snapshot = z.unknown();
const forkedFrom = z.strictObject({
  author: z.strictObject({ userId: z.string().min(1), username: z.string().min(1), displayName: z.string() }),
  source: z.strictObject({ kind: z.string().min(1), id: z.string().min(1) }),
  forkedAt: whole,
});

// ── progression ───────────────────────────────────────────────────────────────

const amount = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('absolute'), si: z.number().positive() }),
  z.strictObject({ kind: z.literal('percent'), pct: z.number().positive().max(100) }),
]);
const appliesTo = missing(z.enum(['all', 'main']));
export const ruleSchema = z.discriminatedUnion('rule', [
  z.strictObject({
    rule: z.literal('linear-load'),
    step: amount,
    increment: z.number().positive(),
    deload: missing(z.strictObject({ afterMisses: z.number().int().min(1), pct: z.number().positive().max(100) })),
    appliesTo,
  }),
  z.strictObject({ rule: z.literal('double-progression'), repMin: z.number().int().min(1), repMax: z.number().int().min(1), step: amount, increment: z.number().positive(), appliesTo }),
  z.strictObject({ rule: z.literal('weekly-increase'), perWeek: amount, increment: z.number().positive(), since: dateKeySchema, appliesTo }),
  z.strictObject({ rule: z.literal('reps-time-increase'), metricKey: z.string().min(1), step: z.number().positive(), appliesTo }),
]);
export type OldRule = z.infer<typeof ruleSchema>;

// ── workouts ──────────────────────────────────────────────────────────────────

const workoutSet = z.strictObject({
  id,
  typeId: setTypeSchema,
  completed: z.boolean(),
  completedAt: missing(z.number()),
  values,
  note: missing(z.string()),
  restSeconds: missing(whole),
  performance: snapshot.optional(),
  bodyMassKg: missing(z.number().positive()),
});
const workoutExercise = z.strictObject({
  id,
  catalogExerciseId: missing(z.string()),
  name: z.string(),
  metrics: z.array(metric),
  setTypes: z.array(setTypeSchema),
  muscles: missing(muscles),
  loadFraction: missing(loadFraction),
  units: missing(units),
  restSeconds: missing(whole),
  note: missing(z.string()),
  progression: missing(
    z.strictObject({
      rule: ruleSchema,
      outcome: z.enum(['increase', 'hold', 'deload']),
      lastPerformedAt: missing(z.number()),
      from: values,
      to: values,
      weeks: missing(whole),
      misses: missing(z.number().int().positive()),
    }),
  ),
  sets: z.array(workoutSet),
});
const workout = z.strictObject({
  id,
  title: z.string(),
  notes: missing(z.string()),
  status: z.enum(['active', 'completed']),
  startedAt: z.number(),
  endedAt: missing(z.number()),
  exercises: z.array(workoutExercise),
  templateId: missing(z.string()),
  scheduled: missing(z.strictObject({ routineId: z.string().min(1), occurrence: whole })),
  performance: snapshot.optional(),
  idempotencyKey: missing(z.string()),
});
export type OldWorkout = z.infer<typeof workout>;
export type OldWorkoutExercise = z.infer<typeof workoutExercise>;
export type OldWorkoutSet = z.infer<typeof workoutSet>;

// ── templates: each of the three shapes an exercise had ───────────────────────

const templateSet = z.strictObject({ id, typeId: setTypeSchema, values, restSeconds: missing(whole) });
/** From September 30: points at the exercise list. */
const listedExercise = z.strictObject({
  id,
  catalogExerciseId: z.string().min(1),
  restSeconds: missing(whole),
  units: missing(units),
  sets: z.array(templateSet),
  progression: missing(ruleSchema),
});
/** From September 30: one from before that matched nothing in the list. */
const unmatchedExercise = z.strictObject({
  id,
  unresolved: z.strictObject({ name: z.string(), catalogExerciseId: missing(z.string()) }),
  restSeconds: missing(whole),
  sets: z.array(templateSet),
});
/** Until September 30, and still in the public version: carries its own copy of the exercise. */
const copiedExercise = z.strictObject({
  id,
  catalogExerciseId: missing(z.string()),
  name: z.string(),
  metrics: z.array(metric),
  setTypes: z.array(setTypeSchema),
  muscles: missing(muscles),
  loadFraction: missing(loadFraction),
  restSeconds: missing(whole),
  sets: z.array(templateSet),
});
const template = z.strictObject({
  id,
  title: z.string().min(1),
  updatedAt: z.number(),
  exercises: z.array(z.union([listedExercise, unmatchedExercise, copiedExercise])),
  forkedFrom: missing(forkedFrom),
});
export type OldTemplate = z.infer<typeof template>;
export type OldTemplateExercise = OldTemplate['exercises'][number];
export type OldTemplateSet = z.infer<typeof templateSet>;

// ── routines ──────────────────────────────────────────────────────────────────

const weekday = z.enum(WEEKDAYS);
const templateId = z.string().min(1);
const routine = z
  .strictObject({
    id: z.string().min(1),
    title: z.string(),
    startDate: dateKeySchema,
    endDate: dateKeySchema,
    timeZone: z.string(),
    schedule: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('weekly'), days: z.partialRecord(weekday, templateId.nullable()) }),
      z.strictObject({ kind: z.literal('rotation'), trainingDays: z.array(weekday).min(1), sequence: z.array(templateId).min(1) }),
    ]),
    missedPolicy: z.enum(['skip', 'carry', 'carry-extend']),
    reminder: missing(z.strictObject({ time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) })),
    planFrom: missing(dateKeySchema),
    history: missing(z.array(z.strictObject({ date: dateKeySchema, templateId, status: z.enum(['done', 'missed', 'skipped']) }))),
    updatedAt: z.number(),
  })
  .refine((r) => r.endDate >= r.startDate, 'ends before it starts');
export type OldRoutine = z.infer<typeof routine>;

// ── the person's own exercises ────────────────────────────────────────────────

const exercise = z.strictObject({
  id,
  name: z.string(),
  aliases: missing(z.array(z.string())),
  muscles,
  loadFraction: missing(loadFraction),
  categories: z.array(z.string()),
  equipment: z.array(z.string()),
  movementPattern: movementPatternSchema,
  metrics: z.array(metric),
  setTypes: z.array(setTypeSchema),
  defaultSetCount: z.number(),
  defaultValues: missing(values),
  description: missing(z.string()),
  imageUrl: missing(z.string()),
  sources: missing(z.array(z.string())),
  forkedFrom: missing(forkedFrom),
  custom: missing(z.literal(true)),
  updatedAt: missing(z.number()),
  embedding: z.unknown().optional(),
  embeddingModel: z.unknown().optional(),
  embeddingDocHash: z.unknown().optional(),
  photo: z.unknown().optional(),
});
export type OldExercise = z.infer<typeof exercise>;

// ── food and body ─────────────────────────────────────────────────────────────

/** SwoleGPT's 41 nutrients, and what each is called in Swole; null for the one Swole has no place for. Energy changes unit. */
export const NUTRIENT_NAMES = {
  energy_kcal: 'energy_j',
  water_g: 'water_g',
  alcohol_g: 'alcohol_g',
  ash_g: null,
  carbohydrate_g: 'carbohydrate_g',
  fiber_g: 'fibre_g',
  sugars_g: 'sugars_g',
  fat_g: 'fat_g',
  fat_saturated_g: 'saturated_fat_g',
  fat_monounsaturated_g: 'monounsaturated_fat_g',
  fat_polyunsaturated_g: 'polyunsaturated_fat_g',
  omega3_g: 'omega3_g',
  omega6_g: 'omega6_g',
  fat_trans_g: 'trans_fat_g',
  cholesterol_mg: 'cholesterol_mg',
  protein_g: 'protein_g',
  vitamin_a_rae_ug: 'vitamin_a_ug',
  vitamin_c_mg: 'vitamin_c_mg',
  vitamin_d_ug: 'vitamin_d_ug',
  vitamin_e_mg: 'vitamin_e_mg',
  vitamin_k_ug: 'vitamin_k_ug',
  thiamin_mg: 'thiamin_mg',
  riboflavin_mg: 'riboflavin_mg',
  niacin_mg: 'niacin_mg',
  pantothenic_acid_mg: 'pantothenic_acid_mg',
  vitamin_b6_mg: 'vitamin_b6_mg',
  biotin_ug: 'biotin_ug',
  folate_ug: 'folate_ug',
  vitamin_b12_ug: 'vitamin_b12_ug',
  choline_mg: 'choline_mg',
  calcium_mg: 'calcium_mg',
  copper_mg: 'copper_mg',
  iodine_ug: 'iodine_ug',
  iron_mg: 'iron_mg',
  magnesium_mg: 'magnesium_mg',
  manganese_mg: 'manganese_mg',
  phosphorus_mg: 'phosphorus_mg',
  potassium_mg: 'potassium_mg',
  selenium_ug: 'selenium_ug',
  sodium_mg: 'sodium_mg',
  zinc_mg: 'zinc_mg',
} as const satisfies Record<string, NutrientId | null>;
export type OldNutrient = keyof typeof NUTRIENT_NAMES;
/** Swole's nutrients SwoleGPT never measured. The type check fails when one is neither here nor above. */
export const NEVER_MEASURED = ['added_sugars_g', 'caffeine_mg'] as const satisfies readonly NutrientId[];
type Unaccounted = Exclude<(typeof NUTRIENT_IDS)[number], Exclude<(typeof NUTRIENT_NAMES)[OldNutrient], null> | (typeof NEVER_MEASURED)[number]>;
null as unknown as Unaccounted satisfies never;

/** The most 100 g of food can hold, as SwoleGPT checked it: 1,000 kcal, or 110 g of anything. */
const mostOf = (k: string) => (k.endsWith('_kcal') ? 1000 : k.endsWith('_ug') ? 110e6 : k.endsWith('_mg') ? 110e3 : 110);
const nutrients = z.partialRecord(z.enum(Object.keys(NUTRIENT_NAMES) as [OldNutrient, ...OldNutrient[]]), z.number().nonnegative().nullable()).refine(
  // A hair over the limit is the rounding of its own check, which worked in grams.
  (n) => Object.entries(n).every(([k, v]) => v == null || v <= mostOf(k) * (1 + 1e-12)),
  'more than 100 g of food can hold',
);
export type OldNutrients = z.infer<typeof nutrients>;

/** The seven published tables SwoleGPT's foods came from, and "custom" for a person's own meal. */
export const foodTableSchema = z.enum(['usda-foundation', 'usda-sr-legacy', 'cnf-2026', 'cofid-2021', 'afcd-r3', 'swiss-7.1', 'bls-4.0', 'custom']);
const foodRef = z.strictObject({ id: z.string().min(1), sourceId: foodTableSchema, name: z.string().min(1) });
const grams = z.number().positive().max(5000);

const foodEntry = z
  .strictObject({
    id: z.string().min(1),
    day: dateKeySchema,
    meal: z.enum(['breakfast', 'lunch', 'dinner', 'snacks']),
    food: foodRef,
    grams,
    portion: missing(z.strictObject({ label: z.string().min(1), gramsPerUnit: z.number().positive(), quantity: z.number().positive() })),
    nutrientsPer100g: nutrients,
    loggedAt: whole,
    updatedAt: whole,
    storedAt: z.unknown().optional(),
  })
  .refine((e) => e.portion == null || Math.abs(e.portion.quantity * e.portion.gramsPerUnit - e.grams) <= 0.01, 'grams and portion disagree');
export type OldFoodEntry = z.infer<typeof foodEntry>;
export type OldMealName = OldFoodEntry['meal'];

const meal = z.strictObject({
  id: z.string().min(1),
  sourceId: z.literal('custom'),
  sourceFoodId: z.string().min(1),
  name: z.string(),
  category: missing(z.string()),
  nutrientsPer100g: nutrients,
  measures: missing(z.array(z.strictObject({ label: z.string().min(1), grams: z.number().positive() }))),
  /** The first meals, of October 3, kept no numbers with each food. */
  ingredients: missing(z.array(z.strictObject({ food: foodRef, grams, nutrientsPer100g: missing(nutrients) }))),
  updatedAt: z.number(),
  embedding: z.unknown().optional(),
  embeddingModel: z.unknown().optional(),
  embeddingDocHash: z.unknown().optional(),
});
export type OldMeal = z.infer<typeof meal>;

const weight = z.strictObject({ id: z.string().min(1), metricId: z.literal('body-mass'), value: z.number().positive().max(400), recordedAt: z.number(), updatedAt: z.number() });
export type OldWeight = z.infer<typeof weight>;

// ── the whole account ─────────────────────────────────────────────────────────

/** Something begun and never saved, of any kind: all SwoleGPT asked of it was an id. It is counted and left out. */
const draft = z.looseObject({ id: z.string(), draft: z.literal(true) });
const savedOrDraft = <T extends z.ZodType>(saved: T) => z.array(z.union([draft, saved]));
export type OldDraft = z.infer<typeof draft>;

export const accountSchema = z.strictObject({
  /** The SwoleGPT account the records belong to. */
  account: z.string().min(1),
  workouts: savedOrDraft(workout),
  templates: savedOrDraft(template),
  routines: savedOrDraft(routine),
  exercises: savedOrDraft(exercise),
  foodLog: savedOrDraft(foodEntry),
  meals: savedOrDraft(meal),
  weights: savedOrDraft(weight),
});
export type OldAccount = z.infer<typeof accountSchema>;

// ── what becomes of each field ────────────────────────────────────────────────

/**
 * `moves`: the same value. `converted`: by a rule of convert.ts. `stays`: something of the person's that Swole has no place
 * for, which is listed for them (keptBack). `left`: the app's own bookkeeping, or a word that is always the same.
 */
export type Outcome = 'moves' | 'converted' | `stays: ${string}` | `left: ${string}`;
type Fields<T> = { [K in keyof Required<T>]: Outcome };

export const OUTCOMES = {
  workout: {
    id: 'converted',
    title: 'converted',
    notes: 'converted',
    status: 'converted',
    startedAt: 'converted',
    endedAt: 'converted',
    exercises: 'converted',
    templateId: 'converted',
    scheduled: 'converted',
    performance: 'left: Swole works medals and totals out again',
    idempotencyKey: 'left: upload bookkeeping',
  } satisfies Fields<OldWorkout>,
  workoutExercise: {
    id: 'converted',
    catalogExerciseId: 'converted',
    name: 'converted',
    metrics: 'converted',
    setTypes: 'moves',
    muscles: 'converted',
    loadFraction: 'converted',
    units: 'converted',
    restSeconds: 'converted',
    note: 'converted',
    progression: 'converted',
    sets: 'converted',
  } satisfies Fields<OldWorkoutExercise>,
  workoutSet: {
    id: 'converted',
    typeId: 'moves',
    completed: 'converted',
    completedAt: 'converted',
    values: 'converted',
    note: 'converted',
    restSeconds: 'converted',
    performance: 'left: Swole works medals and totals out again',
    bodyMassKg: 'converted',
  } satisfies Fields<OldWorkoutSet>,
  template: {
    id: 'converted',
    title: 'converted',
    updatedAt: 'converted',
    exercises: 'converted',
    forkedFrom: 'stays: whom it was copied from',
  } satisfies Fields<OldTemplate>,
  listedExercise: { id: 'converted', catalogExerciseId: 'converted', restSeconds: 'converted', units: 'converted', sets: 'converted', progression: 'converted' } satisfies Fields<z.infer<typeof listedExercise>>,
  unmatchedExercise: { id: 'converted', unresolved: 'converted', restSeconds: 'converted', sets: 'converted' } satisfies Fields<z.infer<typeof unmatchedExercise>>,
  copiedExercise: {
    id: 'converted',
    catalogExerciseId: 'converted',
    name: 'converted',
    metrics: 'converted',
    setTypes: 'converted',
    muscles: 'converted',
    loadFraction: 'converted',
    restSeconds: 'converted',
    sets: 'converted',
  } satisfies Fields<z.infer<typeof copiedExercise>>,
  templateSet: { id: 'converted', typeId: 'moves', values: 'converted', restSeconds: 'converted' } satisfies Fields<OldTemplateSet>,
  routine: {
    id: 'converted',
    title: 'converted',
    startDate: 'moves',
    endDate: 'converted',
    timeZone: 'moves',
    schedule: 'converted',
    missedPolicy: 'converted',
    reminder: 'moves',
    planFrom: 'moves',
    history: 'converted',
    updatedAt: 'converted',
  } satisfies Fields<OldRoutine>,
  exercise: {
    id: 'converted',
    name: 'converted',
    aliases: 'converted',
    muscles: 'converted',
    loadFraction: 'moves',
    categories: 'converted',
    equipment: 'converted',
    movementPattern: 'moves',
    metrics: 'converted',
    setTypes: 'moves',
    defaultSetCount: 'converted',
    defaultValues: 'converted',
    description: 'converted',
    imageUrl: 'stays: its photo',
    sources: 'stays: where it was read about',
    forkedFrom: 'stays: whom it was copied from',
    custom: 'left: everything here is the person’s own',
    updatedAt: 'converted',
    embedding: 'left: search data Swole makes itself',
    embeddingModel: 'left: search data Swole makes itself',
    embeddingDocHash: 'left: search data Swole makes itself',
    photo: 'left: where imageUrl is stored',
  } satisfies Fields<OldExercise>,
  foodEntry: {
    id: 'converted',
    day: 'moves',
    meal: 'moves',
    food: 'converted',
    grams: 'converted',
    portion: 'converted',
    nutrientsPer100g: 'converted',
    loggedAt: 'converted',
    updatedAt: 'left: sync bookkeeping',
    storedAt: 'left: sync bookkeeping',
  } satisfies Fields<OldFoodEntry>,
  meal: {
    id: 'converted',
    sourceId: 'left: always the same word',
    sourceFoodId: 'left: repeats the id',
    name: 'converted',
    category: 'stays: its category',
    nutrientsPer100g: 'converted',
    measures: 'converted',
    ingredients: 'stays: Swole would work the numbers out again from its own foods, and they would change',
    updatedAt: 'converted',
    embedding: 'left: search data Swole makes itself',
    embeddingModel: 'left: search data Swole makes itself',
    embeddingDocHash: 'left: search data Swole makes itself',
  } satisfies Fields<OldMeal>,
  weight: { id: 'converted', metricId: 'converted', value: 'moves', recordedAt: 'converted', updatedAt: 'left: sync bookkeeping' } satisfies Fields<OldWeight>,
} as const;

/** What becomes of each of SwoleGPT's collections: the ones that move are read above, and the review screen names the rest. */
export const COLLECTIONS = {
  workouts: 'converted',
  templates: 'converted',
  routines: 'converted',
  exercises: 'converted',
  food_log: 'converted',
  foods: 'converted',
  lifestyle: 'converted',
  preferences: 'stays: units, theme, week start, notices and which sets count are chosen in Swole',
  avatars: 'stays: the profile photo',
  friend_edges: 'stays: friends, who each have to agree again',
  coach_conversations: 'stays: chats with the coach',
  coach_messages: 'stays: chats with the coach',
  coach_attachments: 'stays: chats with the coach',
  coach_questions: 'stays: chats with the coach',
  coach_pending_actions: 'stays: chats with the coach',
  coach_agent_sessions: 'left: what the coach remembered of a chat',
  coach_usage: 'left: how much the coach was used',
  assistant: 'left: AI drafts under way',
  agent_audit: 'left: the coach’s log',
  training_analytics: 'left: a cache of totals',
  push_devices: 'left: where notices went',
  user: 'left: the sign-in',
  session: 'left: the sign-in',
  changelog: 'left: no one person’s',
  app_releases: 'left: no one person’s',
} as const satisfies Record<string, Outcome>;
