/**
 * Diet commands (lifestyle D-1…D-13, 2.11), one write path for the app and agents (ADR 0048).
 * Swole records and explains; the user or their agent decides. Values are SI except nutrient masses,
 * whose unit is in their key, and food amounts, in the food's basis unit (g, ml or unit) (ADR 0052).
 * A recipe's values are computed by Swole from its ingredients, never sent. An entry points at the
 * food revision it was logged against, so editing a food never moves past days unless
 * `apply_food_to_past` is asked for. Targets past the health guardrail are saved as proposed until the
 * user confirms them in the app (X-6).
 */
import { z } from 'zod';
import { addDays, dayNumber } from '../calendar.ts';
import { textInput } from '../db/limits.ts';
import { assignPositions } from '../db/positions.ts';
import { NUTRIENT_REFERENCES, REFERENCE_SETS } from '../db/references.gen.ts';
import type { BaseTx } from '../db/tx.ts';
import { ENTRY_ORIGIN_IDS, timeCol, type DayStatus, type FoodEntry, type FoodRevision, type MealItem, type NutritionPlan } from '../db/lifestyle-aggregates.ts';
import { offsetOf, isoAtOffset } from '../db/time.ts';
import { dailyWeights } from '../body/trend.ts';
import { countsAsComplete, effectiveKind, isDayFixed } from '../diet/day.ts';
import { expenditure } from '../diet/expenditure.ts';
import { NUTRIENT_IDS, NUTRIENTS, type NutrientId } from '../diet/nutrients.ts';
import { DAY_KINDS, GUARD_REASONS, TargetRuleError, guardLines, judgePlan, mifflinStJeorJ, planOn, proposePlan, type Confirmation, type DayKind, type GuardReason, type PlanTargets } from '../diet/targets.ts';
import { recipeValues, totals, type Nutrients } from '../diet/totals.ts';
import { FOOD_SOURCES, HOUSEHOLD_MEASURES, DIET_TYPES } from '../diet/vocab.ts';
import { BODY, DAY_MS, DIET, ENERGY, KCAL, TARGETS, WESTERNMOST_OFFSET_MIN } from '../lifestyle-constants.ts';
import { ISSUED_AT_SKEW_MS } from '../sync.ts';
import { preferredSteps, rankFor } from '../sources.ts';
import { ageOnDay } from '../profile.ts';
import { happenedAt, isoTime, utcOffsetMinSchema } from './data.ts';
import { CommandError, checkVersion, defineCommand, found, idempotencyKeySchema, noticeSchema, optionalVersionSchema } from './define.ts';
import {
  bodyFacts,
  type BodyFacts,
  dayOf,
  entryName,
  entryNutrients,
  foodEntry,
  isMinorOn,
  liveFood,
  revisionsFor,
  routinePlansWorkout,
  mealSlots,
  shownMealSlots,
  slotFor,
} from './lifestyle-data.ts';

const reads = { actors: ['app', 'agent'] as const, runsOn: 'both' as const, scopes: ['read:health'] as const };
const writes = { actors: ['app', 'agent'] as const, runsOn: 'both' as const, scopes: ['write:diet'] as const };
const appOnly = { actors: ['app'] as const, runsOn: 'both' as const, scopes: [] as const };
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true };
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };
const destructive = { ...write, destructiveHint: true };
const doneOut = z.object({ notices: z.array(noticeSchema) });

const day = z.iso.date().describe('A civil date YYYY-MM-DD.');
const finite = z.number().min(0).max(1e9);
export const nutrientValuesSchema = z
  .strictObject(Object.fromEntries(NUTRIENT_IDS.map((id) => [id, finite.optional()])) as Record<NutrientId, z.ZodOptional<typeof finite>>)
  .describe(`Nutrients per the basis amount, keyed with their unit (${NUTRIENTS.map((n) => n.id).join(', ')}); energy_j in joules. Leave out what is not known: missing is never zero.`);
const basisSchema = z.strictObject({ amount: z.number().gt(0).max(1e6), unit: z.enum(['g', 'ml', 'unit']) });
const portionInput = z.strictObject({
  measureId: z.enum(HOUSEHOLD_MEASURES.map((m) => m.id) as [string, ...string[]]).nullable().default(null),
  label: textInput('food_portions', 'label'),
  basisAmount: z.number().gt(0).max(1e6).describe("How many of the food's basis units one portion is (e.g. 40 for a 40 g roti)."),
});
const foodName = textInput('food_revisions', 'name');
const foodBrand = textInput('food_revisions', 'brand');
const entryNote = textInput('food_entries', 'note');
const quickLabel = textInput('food_entries', 'quick_label');
const mealName = textInput('saved_meals', 'name');

function notFuture(tx: BaseTx, at: string, path: (string | number)[]) {
  if (Date.parse(at) > Date.parse(tx.now) + ISSUED_AT_SKEW_MS) throw new CommandError('invalid', `It is in the future (now is ${tx.now})`, { path });
}

const sourceOf = (id: string) => FOOD_SOURCES.find((s) => s.id === id) ?? { id, kind: 'own', licence: '', attribution: '' };

const nutrientOut = z.record(z.string(), z.number());
const foodOut = z.object({
  id: z.string(),
  kind: z.enum(['food', 'supplement', 'recipe']),
  name: z.string(),
  brand: z.string().nullable(),
  barcode: z.string().nullable(),
  revision: z.number(),
  /** Your own foods only; catalogue foods have no version you can send. */
  version: z.string().nullable(),
  source: z.object({ id: z.string(), attribution: z.string(), licence: z.string(), note: z.string().nullable() }),
  basis: z.object({ amount: z.number(), unit: z.string() }),
  values: nutrientOut,
  portions: z.array(z.object({ id: z.string(), label: z.string(), basisAmount: z.number(), measureId: z.string().nullable() })),
  ingredients: z.array(z.object({ foodId: z.string(), revision: z.number(), amount: z.number() })),
  yieldG: z.number().nullable(),
  servings: z.number().nullable(),
});

const valuesOut = (n: Nutrients) => Object.fromEntries(Object.entries(n).filter(([, v]) => v != null)) as Record<string, number>;

async function foodView(tx: BaseTx, foodId: string, path: (string | number)[]) {
  const f = await liveFood(tx, foodId, path);
  const v = f.value;
  const src = sourceOf(v.sourceId);
  return {
    id: v.id,
    kind: v.kind,
    name: v.current.name,
    brand: v.current.brand,
    barcode: v.barcode,
    revision: v.current.revision,
    version: f.catalogue ? null : String(f.root.version),
    source: { id: src.id, attribution: src.attribution, licence: src.licence, note: v.current.sourceNote },
    basis: { amount: v.current.basisAmount, unit: v.current.basisUnit },
    values: valuesOut(v.current.values),
    portions: v.portions.map((p) => ({ id: p.id, label: p.label, basisAmount: p.basisAmount, measureId: p.measureId })),
    ingredients: v.current.ingredients,
    yieldG: v.current.yieldG,
    servings: v.current.servings,
  };
}

// ── finding foods ─────────────────────────────────────────────────────────────

export const findFoods = defineCommand({
  name: 'find_foods',
  title: 'Find foods',
  description:
    'Searches the food catalogue (open national food tables, the Indian dish set, supplements) and your own foods, recipes and supplements by name, Indian and Hinglish names included ("roti", "dahi", "aloo paratha"). Returns each food with its values per basis amount and its household portions; pass a food id and an amount or portion to log_food. Values carry their unit in their key (protein_g, iron_mg), energy in joules. Always show the source attribution to the user (Open Food Facts data must be attributed).',
  actors: ['agent'],
  runsOn: 'server',
  scopes: ['read:health'],
  input: z.strictObject({
    query: z.string().trim().min(1).max(100),
    limit: z.number().int().min(1).max(25).default(10),
    mine: z.boolean().default(false).describe('Only your own foods.'),
  }),
  output: z.object({ foods: z.array(foodOut) }),
  annotations: readOnly,
  async run(input, tx) {
    const words = input.query.toLowerCase().split(/\s+/).filter(Boolean);
    const own = (await tx.aggregateList('food', { archived_at: null }))
      .filter((x) => words.every((w) => `${x.value.current.name} ${x.value.current.brand ?? ''}`.toLowerCase().includes(w)))
      .slice(0, input.limit);
    const ids = own.map((x) => x.value.id);
    if (!input.mine && ids.length < input.limit) for (const h of await tx.searchFoods(input.query, input.limit - ids.length)) ids.push(h.id);
    return { foods: await Promise.all(ids.map((id) => foodView(tx, id, ['query']))) };
  },
});

export const getFood = defineCommand({
  name: 'get_food',
  title: 'Get a food',
  description: 'One food (catalogue or your own): every nutrient per basis amount, household portions, recipe ingredients, source and attribution, and (your own) its version.',
  ...reads,
  input: z.strictObject({ foodId: z.string().max(80) }),
  output: z.object({ food: foodOut }),
  annotations: readOnly,
  async run(input, tx) {
    return { food: await foodView(tx, input.foodId, ['foodId']) };
  },
});

// ── your own foods, supplements and recipes ───────────────────────────────────

const ingredientInput = z.strictObject({ foodId: z.string().max(80), amount: z.number().gt(0).max(1e6).describe("In the ingredient's basis unit (grams for most foods).") });
const ownSources = ['own', 'label', 'off', 'copy'] as const;

const foodFields = {
  name: foodName,
  brand: foodBrand.nullable().optional(),
  barcode: z.string().regex(/^[0-9]{8,14}$/).nullable().optional(),
  basis: basisSchema.optional().describe('What the values are per. Default 100 g. A tablet is { amount: 1, unit: "unit" }.'),
  values: nutrientValuesSchema.optional().describe('Foods and supplements only; a recipe is computed from its ingredients.'),
  portions: z.array(portionInput).max(20).optional(),
  ingredients: z.array(ingredientInput).min(1).max(200).optional().describe('Recipes only.'),
  yieldG: z.number().gt(0).max(1e6).optional().describe('Recipes: the cooked pot weight in grams; values become per 100 g of it.'),
  servings: z.number().gt(0).max(1000).optional().describe('Recipes, instead of yieldG: how many servings it makes; values become per serving.'),
};

/** A revision from input (recipe values computed from the ingredients' current revisions). */
async function buildRevision(
  tx: BaseTx,
  kind: 'food' | 'supplement' | 'recipe',
  revision: number,
  x: { name: string; brand?: string | null; basis?: z.infer<typeof basisSchema>; values?: Nutrients; ingredients?: { foodId: string; amount: number }[]; yieldG?: number; servings?: number },
  selfId: string,
): Promise<FoodRevision> {
  if (kind === 'recipe') {
    if (!x.ingredients?.length) throw new CommandError('invalid', 'A recipe needs ingredients', { path: ['ingredients'] });
    if (x.values) throw new CommandError('invalid', "A recipe's values are computed from its ingredients: leave values out", { path: ['values'] });
    if ((x.yieldG == null) === (x.servings == null)) throw new CommandError('invalid', 'Give the cooked weight (yieldG) or the number of servings, one of them', { path: ['yieldG'] });
    const ings = [];
    for (const [i, ing] of x.ingredients.entries()) {
      if (ing.foodId === selfId) throw new CommandError('invalid', 'A recipe cannot contain itself', { path: ['ingredients', i, 'foodId'] });
      const f = await liveFood(tx, ing.foodId, ['ingredients', i, 'foodId']);
      ings.push({ ref: { foodId: ing.foodId, revision: f.value.current.revision, amount: ing.amount }, calc: { values: f.value.current.values, basisAmount: f.value.current.basisAmount, basisUnit: f.value.current.basisUnit, amount: ing.amount } });
    }
    const r = recipeValues(
      ings.map((i) => i.calc),
      x.yieldG != null ? { yieldG: x.yieldG } : { servings: x.servings! },
    );
    return { revision, name: x.name, brand: x.brand ?? null, basisAmount: r.basis.basisAmount, basisUnit: r.basis.basisUnit, yieldG: x.yieldG ?? null, servings: x.servings ?? null, values: r.values, ingredients: ings.map((i) => i.ref), createdAt: tx.now, sourceNote: null };
  }
  if (x.ingredients || x.yieldG != null || x.servings != null) throw new CommandError('invalid', 'Only a recipe has ingredients, a yield or servings', { path: ['ingredients'] });
  if (x.values?.energy_j == null) throw new CommandError('invalid', 'values.energy_j is required (joules per basis amount)', { path: ['values', 'energy_j'] });
  const basis = x.basis ?? { amount: 100, unit: 'g' as const };
  return { revision, name: x.name, brand: x.brand ?? null, basisAmount: basis.amount, basisUnit: basis.unit, yieldG: null, servings: null, values: x.values, ingredients: [], createdAt: tx.now, sourceNote: null };
}

export const createFood = defineCommand({
  name: 'create_food',
  title: 'Create a food, supplement or recipe',
  description:
    'Makes your own food (from a label, a packaged product or your own values), supplement (per tablet: basis { amount: 1, unit: "unit" }) or recipe (ingredients by weight plus the cooked weight or number of servings; Swole computes its values). Returns its id.',
  ...writes,
  input: z.strictObject({
    kind: z.enum(['food', 'supplement', 'recipe']),
    ...foodFields,
    source: z.enum(ownSources).default('own').describe("own (your values), label (read from a nutrition label), off (Open Food Facts, sourceRef = barcode), copy (your copy of a catalogue food, sourceRef = its id)."),
    sourceRef: z.string().max(120).nullable().default(null),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: z.object({ food: z.object({ id: z.string(), version: z.string(), revision: z.number() }), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    if (input.kind === 'recipe' && input.source !== 'own') throw new CommandError('invalid', 'A recipe is always your own', { path: ['source'] });
    const id = tx.uuid();
    const current = await buildRevision(tx, input.kind, 1, input, id);
    await tx.put('food', null, {
      id,
      kind: input.kind,
      barcode: input.barcode ?? null,
      sourceId: input.source,
      sourceRef: input.sourceRef,
      updatedAt: tx.now,
      current,
      portions: (input.portions ?? []).map((p) => ({ id: tx.uuid(), measureId: p.measureId, label: p.label, basisAmount: p.basisAmount })),
    });
    return { food: { id, version: tx.newVersion(), revision: 1 }, notices: [] };
  },
});

async function ownFood(tx: BaseTx, foodId: string, version: string | undefined) {
  if (foodId.startsWith('f-')) throw new CommandError('forbidden', 'Catalogue foods cannot be changed: create_food with source "copy" makes your own copy', { path: ['foodId'] });
  const f = await foodEntry(tx, foodId);
  found(f && (f.root.archived_at == null ? f : null), 'food', foodId, ['foodId']);
  await checkVersion(tx, 'foods', { id: foodId }, version, 'food');
  return f!.value;
}

export const updateFood = defineCommand({
  name: 'update_food',
  title: 'Change your food, supplement or recipe',
  description:
    'Changes one of your own foods. Values, basis, name, brand or ingredients make a new revision: entries already logged keep the revision they were logged with (use apply_food_to_past to move them). Only what is sent changes.',
  ...writes,
  input: z.strictObject({
    foodId: z.uuid(),
    version: optionalVersionSchema,
    name: foodName.optional(),
    brand: foodFields.brand,
    barcode: foodFields.barcode,
    basis: foodFields.basis,
    values: foodFields.values,
    portions: foodFields.portions,
    ingredients: foodFields.ingredients,
    yieldG: foodFields.yieldG,
    servings: foodFields.servings,
    idempotencyKey: idempotencyKeySchema,
  }),
  output: z.object({ revision: z.number(), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const cur = await ownFood(tx, input.foodId, input.version);
    const revised = input.name != null || input.brand !== undefined || input.basis || input.values || input.ingredients || input.yieldG != null || input.servings != null;
    let current = cur.current;
    if (revised) {
      const c = cur.current;
      const recipe = cur.kind === 'recipe';
      current = await buildRevision(
        tx,
        cur.kind,
        c.revision + 1,
        {
          name: input.name ?? c.name,
          brand: input.brand !== undefined ? input.brand : c.brand,
          basis: recipe ? undefined : (input.basis ?? { amount: c.basisAmount, unit: c.basisUnit }),
          values: recipe ? undefined : (input.values ?? c.values),
          ingredients: recipe ? (input.ingredients ?? c.ingredients.map((i) => ({ foodId: i.foodId, amount: i.amount }))) : input.ingredients,
          yieldG: recipe ? (input.yieldG ?? (input.servings != null ? undefined : (c.yieldG ?? undefined))) : input.yieldG,
          servings: recipe ? (input.servings ?? (input.yieldG != null ? undefined : (c.servings ?? undefined))) : input.servings,
        },
        cur.id,
      );
    }
    await tx.put('food', cur, {
      ...cur,
      barcode: input.barcode !== undefined ? input.barcode : cur.barcode,
      updatedAt: tx.now,
      current,
      portions: input.portions ? input.portions.map((p, i) => ({ id: cur.portions[i]?.id ?? tx.uuid(), measureId: p.measureId, label: p.label, basisAmount: p.basisAmount })) : cur.portions,
    });
    return { revision: current.revision, notices: [] };
  },
});

export const deleteFood = defineCommand({
  name: 'delete_food',
  title: 'Delete your food',
  description: 'Deletes one of your own foods, supplements or recipes. Entries already logged keep their values; saved meals and stacks that use it keep it until you change them.',
  ...writes,
  input: z.strictObject({ foodId: z.uuid(), version: optionalVersionSchema, idempotencyKey: idempotencyKeySchema }),
  output: doneOut,
  annotations: destructive,
  async run(input, tx) {
    await ownFood(tx, input.foodId, input.version);
    tx.update('foods', { id: input.foodId }, { archived_at: tx.now });
    return { notices: [] };
  },
});

export const restoreFood = defineCommand({
  name: 'restore_food',
  title: 'Bring back a deleted food',
  description: 'Undoes delete_food from the app (an editor’s "keep mine").',
  ...appOnly,
  input: z.strictObject({ foodId: z.uuid() }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const f = await foodEntry(tx, input.foodId);
    if (!f || f.catalogue) throw new CommandError('not_found', `No food with id ${input.foodId}`, { path: ['foodId'] });
    tx.update('foods', { id: input.foodId }, { archived_at: null });
    return { notices: [] };
  },
});

export const applyFoodToPast = defineCommand({
  name: 'apply_food_to_past',
  title: "Apply a food's current values to past entries",
  description:
    "Moves your entries of a food (your own, or a catalogue food that was corrected) logged against an earlier revision to its current one, from a day on (default: all). Past days' totals change; nothing else does.",
  ...writes,
  input: z.strictObject({ foodId: z.string().max(80), fromDay: day.optional(), idempotencyKey: idempotencyKeySchema }),
  output: z.object({ moved: z.number(), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const f = await liveFood(tx, input.foodId, ['foodId']);
    const rev = f.value.current.revision;
    const entries = await tx.select('food_entries', { food_id: input.foodId, ...(input.fromDay ? { day: { gte: input.fromDay } } : {}) });
    let moved = 0;
    for (const e of entries)
      if (e.food_revision !== rev) {
        tx.update('food_entries', { id: e.id }, { food_revision: rev });
        moved++;
      }
    return { moved, notices: [] };
  },
});

// ── logging ───────────────────────────────────────────────────────────────────

const logItem = z
  .strictObject({
    foodId: z.string().max(80).optional().describe('A food id from find_foods or your own foods. Leave out for a quick add.'),
    amount: z.number().gt(0).max(1e5).optional().describe("How much, in the food's basis unit (grams for most foods, ml for drinks, units for tablets)."),
    portionId: z.uuid().optional().describe("One of the food's portions (find_foods lists them)."),
    quantity: z.number().gt(0).max(1000).optional().describe('How many portions (with portionId). Default 1.'),
    quick: z.strictObject({ label: quickLabel, values: nutrientValuesSchema }).optional().describe('A quick add: a label and the values eaten (energy_j required), when no food fits.'),
    note: entryNote.optional(),
  })
  .describe('One food eaten: a food id with an amount or a portion, or a quick add.');

async function entryFromItem(tx: BaseTx, item: z.infer<typeof logItem>, base: { at: string; mealSlotId: string; origin: FoodEntry['origin']; stackId?: string | null; savedMealId?: string | null }, path: (string | number)[], id = tx.uuid()): Promise<FoodEntry> {
  if ((item.foodId == null) === (item.quick == null)) throw new CommandError('invalid', 'Give a foodId or a quick add, one of them', { path });
  if (item.quick) {
    if (item.quick.values.energy_j == null) throw new CommandError('invalid', 'A quick add needs energy_j', { path: [...path, 'quick', 'values', 'energy_j'] });
    return { id, at: base.at, mealSlotId: base.mealSlotId, food: null, quantity: 1, portion: null, quickLabel: item.quick.label, quick: item.quick.values, origin: 'quick', stackId: base.stackId ?? null, savedMealId: base.savedMealId ?? null, note: item.note ?? '' };
  }
  const f = await liveFood(tx, item.foodId!, [...path, 'foodId']);
  let quantity: number;
  let portion: FoodEntry['portion'] = null;
  if (item.portionId) {
    if (item.amount != null) throw new CommandError('invalid', 'Give an amount or a portion, not both', { path: [...path, 'amount'] });
    const p = f.value.portions.find((x) => x.id === item.portionId);
    if (!p) throw new CommandError('not_found', `That food has no portion ${item.portionId}`, { path: [...path, 'portionId'] });
    quantity = item.quantity ?? 1;
    portion = { label: p.label, basisAmount: p.basisAmount };
  } else {
    if (item.amount == null) throw new CommandError('invalid', 'Give an amount (in the food’s basis unit) or a portionId', { path: [...path, 'amount'] });
    quantity = item.amount;
  }
  return { id, at: base.at, mealSlotId: base.mealSlotId, food: { id: f.value.id, revision: f.value.current.revision }, quantity, portion, quickLabel: null, quick: null, origin: base.origin, stackId: base.stackId ?? null, savedMealId: base.savedMealId ?? null, note: item.note ?? '' };
}

const entryRef = z.object({ id: z.string(), version: z.string() });

export const logFood = defineCommand({
  name: 'log_food',
  title: 'Log food',
  description:
    'Logs what was eaten: one or more items (a food id with an amount in its basis unit or a portion and quantity, or a quick add with a label and values), at a time with the user\'s UTC offset (required: it decides the day) in a meal slot (default: the slot whose usual time is nearest that local time). "Log lunch: two rotis, dal, 150 g chicken" is one call with three items. Returns each entry with its version.',
  ...writes,
  input: z.strictObject({
    items: z.array(logItem).min(1).max(50),
    at: happenedAt('When it was eaten'),
    mealSlotId: z.uuid().optional().describe('A meal slot from get_day. Default: by time.'),
    origin: z.enum(ENTRY_ORIGIN_IDS).optional().describe('How it was logged (the app says; agents leave it out).'),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: z.object({ entries: z.array(entryRef), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const at = input.at;
    notFuture(tx, at, ['at']);
    const mealSlotId = await slotFor(tx, at, input.mealSlotId, ['mealSlotId']);
    const origin = tx.actor.kind === 'agent' ? 'agent' : (input.origin ?? 'search');
    const out = [];
    for (const [i, item] of input.items.entries()) {
      const e = await entryFromItem(tx, item, { at, mealSlotId, origin }, ['items', i]);
      await tx.put('food_entry', null, e);
      out.push({ id: e.id, version: tx.newVersion() });
    }
    return { entries: out, notices: [] };
  },
});

async function entryToChange(tx: BaseTx, id: string, version: string | undefined) {
  const e = await tx.aggregate('food_entry', { id });
  found(e, 'food_entry', id, ['entryId']);
  await checkVersion(tx, 'food_entries', { id }, version, 'food_entry');
  return e!;
}

export const updateFoodEntry = defineCommand({
  name: 'update_food_entry',
  title: 'Change a food entry',
  description: 'Changes an entry: amount or portion quantity, time, meal slot, note, or a quick add’s label and values. Only what is sent changes.',
  ...writes,
  input: z.strictObject({
    entryId: z.uuid(),
    version: optionalVersionSchema,
    amount: z.number().gt(0).max(1e5).optional().describe('In the food’s basis unit (an entry logged by amount).'),
    quantity: z.number().gt(0).max(1000).optional().describe('Portions (an entry logged by portion).'),
    at: isoTime.optional(),
    mealSlotId: z.uuid().optional(),
    note: entryNote.optional(),
    quick: z.strictObject({ label: quickLabel.optional(), values: nutrientValuesSchema.optional() }).optional(),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: doneOut,
  annotations: write,
  coalesceKey: (i) => `food_entry:${i.entryId}:${Object.keys(i).sort().join(',')}`,
  async run(input, tx) {
    const cur = await entryToChange(tx, input.entryId, input.version);
    if (input.at) notFuture(tx, input.at, ['at']);
    if (input.amount != null && cur.portion) throw new CommandError('invalid', 'This entry was logged by portion: change quantity', { path: ['amount'] });
    if (input.quantity != null && !cur.portion && cur.food) throw new CommandError('invalid', 'This entry was logged by amount: change amount', { path: ['quantity'] });
    if (input.quick && cur.food) throw new CommandError('invalid', 'Only a quick add has its own label and values', { path: ['quick'] });
    const at = input.at ?? cur.at;
    const mealSlotId = input.mealSlotId ? await slotFor(tx, at, input.mealSlotId, ['mealSlotId']) : cur.mealSlotId;
    const quick = input.quick?.values ?? cur.quick;
    if (!cur.food && quick?.energy_j == null) throw new CommandError('invalid', 'A quick add needs energy_j', { path: ['quick', 'values', 'energy_j'] });
    await tx.put('food_entry', cur, {
      ...cur,
      at,
      mealSlotId,
      quantity: input.amount ?? input.quantity ?? cur.quantity,
      note: input.note ?? cur.note,
      quickLabel: input.quick?.label ?? cur.quickLabel,
      quick: cur.food ? null : quick,
    });
    return { notices: [] };
  },
});

export const deleteFoodEntry = defineCommand({
  name: 'delete_food_entry',
  title: 'Delete a food entry',
  description: 'Deletes one food entry from its day.',
  ...writes,
  input: z.strictObject({ entryId: z.uuid(), version: optionalVersionSchema, idempotencyKey: idempotencyKeySchema }),
  output: doneOut,
  annotations: destructive,
  async run(input, tx) {
    const cur = await entryToChange(tx, input.entryId, input.version);
    tx.delete('food_entries', { id: cur.id });
    return { notices: [] };
  },
});

/** The same local time on another day, at the entry's own offset. */
function onDay(at: string, toDay: string): string {
  const off = offsetOf(at);
  const local = isoAtOffset(at, off);
  return `${toDay}${local.slice(10)}`;
}

async function copyEntries(tx: BaseTx, fromDay: string, toDay: string, mealSlotId: string | null, toMealSlotId: string | null) {
  if (fromDay === toDay && !toMealSlotId) throw new CommandError('invalid', 'Copy to another day or meal', { path: ['toDay'] });
  const where = { day: fromDay, ...(mealSlotId ? { meal_slot_id: mealSlotId } : {}) };
  const list = await tx.aggregates('food_entry', where, [['at', 'asc'], ['id', 'asc']]);
  if (!list.length) throw new CommandError('not_found', `Nothing logged on ${fromDay}${mealSlotId ? ' in that meal' : ''}`, { path: ['fromDay'] });
  const target = toMealSlotId ? await slotFor(tx, onDay(list[0]!.at, toDay), toMealSlotId, ['toMealSlotId']) : null;
  const out = [];
  for (const e of list) {
    const at = onDay(e.at, toDay);
    notFuture(tx, at, ['toDay']);
    const copy: FoodEntry = { ...e, id: tx.uuid(), at, mealSlotId: target ?? e.mealSlotId, origin: e.food ? 'copy' : 'quick', stackId: null, savedMealId: null };
    await tx.put('food_entry', null, copy);
    out.push({ id: copy.id, version: tx.newVersion() });
  }
  return out;
}

export const copyMeal = defineCommand({
  name: 'copy_meal',
  title: 'Copy a meal to another day',
  description: 'Copies every entry of one meal slot on a day to another day (same times and slot, or another slot). Returns the new entries.',
  ...writes,
  input: z.strictObject({ fromDay: day, mealSlotId: z.uuid(), toDay: day, toMealSlotId: z.uuid().optional(), idempotencyKey: idempotencyKeySchema }),
  output: z.object({ entries: z.array(entryRef), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    return { entries: await copyEntries(tx, input.fromDay, input.toDay, input.mealSlotId, input.toMealSlotId ?? null), notices: [] };
  },
});

export const copyDay = defineCommand({
  name: 'copy_day',
  title: 'Copy a day',
  description: 'Copies every entry of a day to another day, at the same times and in the same meal slots.',
  ...writes,
  input: z.strictObject({ fromDay: day, toDay: day, idempotencyKey: idempotencyKeySchema }),
  output: z.object({ entries: z.array(entryRef), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    return { entries: await copyEntries(tx, input.fromDay, input.toDay, null, null), notices: [] };
  },
});

// ── saved meals and daily stacks ──────────────────────────────────────────────

const mealItemInput = z.strictObject({
  foodId: z.string().max(80),
  amount: z.number().gt(0).max(1e5).optional().describe('In the food’s basis unit.'),
  portionId: z.uuid().optional(),
  quantity: z.number().gt(0).max(1000).optional(),
});

async function mealItems(tx: BaseTx, items: readonly z.infer<typeof mealItemInput>[]): Promise<MealItem[]> {
  const out: MealItem[] = [];
  for (const [i, it] of items.entries()) {
    const e = await entryFromItem(tx, it, { at: tx.now, mealSlotId: '', origin: 'saved_meal' }, ['items', i], 'x');
    out.push({ foodId: e.food!.id, quantity: e.quantity, portion: e.portion });
  }
  return out;
}

/** Entries for a meal's or stack's items (each at the current revision of its food). */
async function itemEntries(tx: BaseTx, items: readonly MealItem[], base: { at: string; mealSlotId: string; origin: FoodEntry['origin']; stackId?: string; savedMealId?: string }, ids: (i: number) => string) {
  const out = [];
  for (const [i, it] of items.entries()) {
    const f = await liveFood(tx, it.foodId, ['items', i, 'foodId']);
    const e: FoodEntry = { id: ids(i), at: base.at, mealSlotId: base.mealSlotId, food: { id: it.foodId, revision: f.value.current.revision }, quantity: it.quantity, portion: it.portion, quickLabel: null, quick: null, origin: base.origin, stackId: base.stackId ?? null, savedMealId: base.savedMealId ?? null, note: '' };
    out.push(e);
  }
  return out;
}

const savedMealOut = z.object({ id: z.string(), version: z.string() });

export const createSavedMeal = defineCommand({
  name: 'create_saved_meal',
  title: 'Save a meal',
  description: 'Saves a group of foods logged together ("usual breakfast"), each with an amount or a portion. log_saved_meal logs it in one call.',
  ...writes,
  input: z.strictObject({ name: mealName, items: z.array(mealItemInput).min(1).max(100), idempotencyKey: idempotencyKeySchema }),
  output: z.object({ savedMeal: savedMealOut, notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const id = tx.uuid();
    await tx.put('saved_meal', null, { id, name: input.name, items: await mealItems(tx, input.items) });
    return { savedMeal: { id, version: tx.newVersion() }, notices: [] };
  },
});

async function liveSavedMeal(tx: BaseTx, id: string, version: string | undefined, check = true) {
  const e = await tx.aggregateEntry('saved_meal', { id });
  found(e && e.root.archived_at == null ? e : null, 'saved_meal', id, ['savedMealId']);
  if (check) await checkVersion(tx, 'saved_meals', { id }, version, 'saved_meal');
  return e!.value;
}

export const updateSavedMeal = defineCommand({
  name: 'update_saved_meal',
  title: 'Change a saved meal',
  description: 'Renames a saved meal or replaces its items.',
  ...writes,
  input: z.strictObject({ savedMealId: z.uuid(), version: optionalVersionSchema, name: mealName.optional(), items: z.array(mealItemInput).min(1).max(100).optional(), idempotencyKey: idempotencyKeySchema }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const cur = await liveSavedMeal(tx, input.savedMealId, input.version);
    await tx.put('saved_meal', cur, { ...cur, name: input.name ?? cur.name, items: input.items ? await mealItems(tx, input.items) : cur.items });
    return { notices: [] };
  },
});

export const deleteSavedMeal = defineCommand({
  name: 'delete_saved_meal',
  title: 'Delete a saved meal',
  description: 'Deletes a saved meal. Entries already logged from it stay.',
  ...writes,
  input: z.strictObject({ savedMealId: z.uuid(), version: optionalVersionSchema, idempotencyKey: idempotencyKeySchema }),
  output: doneOut,
  annotations: destructive,
  async run(input, tx) {
    await liveSavedMeal(tx, input.savedMealId, input.version);
    tx.update('saved_meals', { id: input.savedMealId }, { archived_at: tx.now });
    return { notices: [] };
  },
});

export const logSavedMeal = defineCommand({
  name: 'log_saved_meal',
  title: 'Log a saved meal',
  description: "Logs every item of a saved meal, at a time with the user's UTC offset (required: it decides the day) in a meal slot (default by that local time).",
  ...writes,
  input: z.strictObject({ savedMealId: z.uuid(), at: happenedAt('When it was eaten'), mealSlotId: z.uuid().optional(), idempotencyKey: idempotencyKeySchema }),
  output: z.object({ entries: z.array(entryRef), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const meal = await liveSavedMeal(tx, input.savedMealId, undefined, false);
    const at = input.at;
    notFuture(tx, at, ['at']);
    const mealSlotId = await slotFor(tx, at, input.mealSlotId, ['mealSlotId']);
    const out = [];
    for (const e of await itemEntries(tx, meal.items, { at, mealSlotId, origin: 'saved_meal', savedMealId: meal.id }, () => tx.uuid())) {
      await tx.put('food_entry', null, e);
      out.push({ id: e.id, version: tx.newVersion() });
    }
    return { entries: out, notices: [] };
  },
});

const stackName = textInput('daily_stacks', 'name');
const localTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).describe('Local time HH:MM.');

export const createStack = defineCommand({
  name: 'create_stack',
  title: 'Create a daily stack',
  description:
    'Makes a daily stack: items logged together each day with one tap (the supplement stack, "morning chai ×2"), in a meal slot at a local time, optionally logged automatically each day (`autoLog`).',
  ...writes,
  input: z.strictObject({ name: stackName, items: z.array(mealItemInput).min(1).max(100), mealSlotId: z.uuid(), localTime: localTimeSchema.nullable().default(null), autoLog: z.boolean().default(false), idempotencyKey: idempotencyKeySchema }),
  output: z.object({ stack: z.object({ id: z.string(), version: z.string() }), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const mealSlotId = await slotFor(tx, tx.now, input.mealSlotId, ['mealSlotId']);
    const id = tx.uuid();
    await tx.put('daily_stack', null, { id, name: input.name, autoLog: input.autoLog, mealSlotId, localTime: input.localTime, items: await mealItems(tx, input.items) });
    return { stack: { id, version: tx.newVersion() }, notices: [] };
  },
});

async function liveStack(tx: BaseTx, id: string, version: string | undefined, check = true) {
  const e = await tx.aggregateEntry('daily_stack', { id });
  found(e && e.root.archived_at == null ? e : null, 'daily_stack', id, ['stackId']);
  if (check) await checkVersion(tx, 'daily_stacks', { id }, version, 'daily_stack');
  return e!.value;
}

export const updateStack = defineCommand({
  name: 'update_stack',
  title: 'Change a daily stack',
  description: 'Changes a stack’s name, items, meal slot, time or automatic logging. Only what is sent changes.',
  ...writes,
  input: z.strictObject({
    stackId: z.uuid(),
    version: optionalVersionSchema,
    name: stackName.optional(),
    items: z.array(mealItemInput).min(1).max(100).optional(),
    mealSlotId: z.uuid().optional(),
    localTime: localTimeSchema.nullable().optional(),
    autoLog: z.boolean().optional(),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const cur = await liveStack(tx, input.stackId, input.version);
    await tx.put('daily_stack', cur, {
      ...cur,
      name: input.name ?? cur.name,
      items: input.items ? await mealItems(tx, input.items) : cur.items,
      mealSlotId: input.mealSlotId ? await slotFor(tx, tx.now, input.mealSlotId, ['mealSlotId']) : cur.mealSlotId,
      localTime: input.localTime !== undefined ? input.localTime : cur.localTime,
      autoLog: input.autoLog ?? cur.autoLog,
    });
    return { notices: [] };
  },
});

export const deleteStack = defineCommand({
  name: 'delete_stack',
  title: 'Delete a daily stack',
  description: 'Deletes a stack. Entries already logged from it stay.',
  ...writes,
  input: z.strictObject({ stackId: z.uuid(), version: optionalVersionSchema, idempotencyKey: idempotencyKeySchema }),
  output: doneOut,
  annotations: destructive,
  async run(input, tx) {
    await liveStack(tx, input.stackId, input.version);
    tx.update('daily_stacks', { id: input.stackId }, { archived_at: tx.now });
    return { notices: [] };
  },
});

/**
 * The entries of a stack on a day have name-based ids (stack, day, item position), so the phone that
 * opens first (or the background task) and any other phone or agent make the same rows, and the
 * server keeps one (lifestyle 2.4). Logging a stack twice on a day adds nothing.
 */
export const stackEntryId = (tx: BaseTx, stackId: string, day: string, position: number) => tx.derivedId(stackId, day, String(position));

export const logStack = defineCommand({
  name: 'log_stack',
  title: 'Log a daily stack',
  description:
    "Logs a daily stack at `at`, when it was taken (a time with the user's UTC offset, required: it decides the day and the hour). The stack's own local time is when the app logs a stack that logs itself; send `at` at that time to log it there. Logging it again the same day adds nothing.",
  ...writes,
  input: z.strictObject({ stackId: z.uuid(), at: happenedAt('When it was taken (its day and time)'), idempotencyKey: idempotencyKeySchema }),
  output: z.object({ entries: z.array(entryRef), added: z.number(), notices: z.array(noticeSchema) }),
  annotations: { ...write, idempotentHint: true },
  async run(input, tx) {
    const s = await liveStack(tx, input.stackId, undefined, false);
    const off = offsetOf(input.at);
    const d = dayOf(input.at);
    const at = isoAtOffset(input.at, off);
    notFuture(tx, at, ['at']);
    const entries = await itemEntries(tx, s.items, { at, mealSlotId: s.mealSlotId, origin: 'stack', stackId: s.id }, (i) => stackEntryId(tx, s.id, d, i));
    const out = [];
    let added = 0;
    for (const e of entries) {
      const exists = await tx.get('food_entries', { id: e.id });
      if (!exists) {
        await tx.put('food_entry', null, e);
        added++;
        out.push({ id: e.id, version: tx.newVersion() });
      } else out.push({ id: e.id, version: String(exists.version) });
    }
    return { entries: out, added, notices: [] };
  },
});

// ── days: kind, completeness, water ───────────────────────────────────────────

/**
 * The day's stored status, else the kind it starts with (from the routine's plan): one rule for every
 * command that reads a day's kind (get_day, get_nutrition_summary, set_day_status). `offset` is the
 * stored status's offset (when the day ends), null while the day has none.
 */
export async function dayKindOf(tx: BaseTx, d: string): Promise<{ kind: DayKind; complete: boolean; stored: DayStatus | null; offset: number | null }> {
  const stored = await tx.aggregate('day_status', { day: d });
  if (stored) return { kind: stored.kind, complete: stored.complete, stored, offset: stored.utcOffsetMin };
  const [settings, planned, workouts] = await Promise.all([
    tx.aggregate('lifestyle_settings', {}),
    routinePlansWorkout(tx, d),
    tx.select('workouts', { day: d, ended_at: { ne: null } }, [], 1),
  ]);
  return {
    kind: effectiveKind({ stored: null, routinePlansWorkout: planned, workoutDone: workouts.length > 0, workoutMakesTrainingDay: settings?.workoutMakesTrainingDay ?? false }),
    complete: false,
    stored: null,
    offset: null,
  };
}

export const setDayStatus = defineCommand({
  name: 'set_day_status',
  title: "Set a day's kind or mark it complete",
  description:
    "Sets a day's kind (training, rest or fasting: a fasting day counts as complete and uses its own targets) or marks it complete (every food that day is logged; only complete days count toward the expenditure estimate). A day is fixed once it has ended at the user's UTC offset (utcOffsetMin, required; the offset of the day's first status is kept): its kind and completeness no longer change.",
  ...writes,
  input: z.strictObject({ day, utcOffsetMin: utcOffsetMinSchema, kind: z.enum(DAY_KINDS).optional(), complete: z.boolean().optional(), version: optionalVersionSchema, idempotencyKey: idempotencyKeySchema }),
  output: z.object({ day: z.string(), kind: z.enum(DAY_KINDS), complete: z.boolean(), notices: z.array(noticeSchema) }),
  annotations: write,
  coalesceKey: (i) => `day_status:${i.day}:${[i.kind != null && 'k', i.complete != null && 'c'].filter(Boolean).join('')}`,
  async run(input, tx) {
    const cur = await dayKindOf(tx, input.day);
    if (cur.stored && input.version != null) await checkVersion(tx, 'day_statuses', { day: input.day }, input.version, 'day_status');
    const offset = cur.offset ?? input.utcOffsetMin;
    if (isDayFixed(input.day, offset, tx.now)) throw new CommandError('conflict', `${input.day} has ended: its kind and completeness are fixed`, { path: ['day'], reason: 'day_fixed' });
    const next = { day: input.day, kind: input.kind ?? cur.kind, complete: input.complete ?? cur.complete, utcOffsetMin: offset };
    await tx.put('day_status', cur.stored, next);
    return { day: next.day, kind: next.kind, complete: next.complete, notices: [] };
  },
});

export const logWater = defineCommand({
  name: 'log_water',
  title: 'Log water',
  description: 'Logs water drunk, in m³ (250 ml = 0.00025), or a number of the user’s glasses or bottles (their sizes are in the app’s settings). One entry is at most 5 l.',
  ...writes,
  input: z
    .strictObject({
      volumeM3: z.number().gt(0).max(0.005).optional(),
      glasses: z.number().int().min(1).max(20).optional(),
      bottles: z.number().int().min(1).max(10).optional(),
      at: happenedAt('When it was drunk'),
      idempotencyKey: idempotencyKeySchema,
    }),
  output: z.object({ entry: entryRef, notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const given = [input.volumeM3, input.glasses, input.bottles].filter((x) => x != null).length;
    if (given !== 1) throw new CommandError('invalid', 'Give volumeM3, glasses or bottles, one of them', { path: ['volumeM3'] });
    let volume = input.volumeM3;
    if (volume == null) {
      const s = await tx.aggregate('lifestyle_settings', {});
      const size = input.glasses != null ? s?.glassM3 : s?.bottleM3;
      if (!size) throw new CommandError('invalid', `No ${input.glasses != null ? 'glass' : 'bottle'} size is set: send volumeM3`, { path: [input.glasses != null ? 'glasses' : 'bottles'] });
      volume = size * (input.glasses ?? input.bottles!);
    }
    const at = input.at;
    notFuture(tx, at, ['at']);
    const id = tx.uuid();
    await tx.put('water_entry', null, { id, at, volumeM3: volume });
    return { entry: { id, version: tx.newVersion() }, notices: [] };
  },
});

export const deleteWaterEntry = defineCommand({
  name: 'delete_water_entry',
  title: 'Delete a water entry',
  description: 'Deletes one water entry.',
  ...writes,
  input: z.strictObject({ entryId: z.uuid(), version: optionalVersionSchema, idempotencyKey: idempotencyKeySchema }),
  output: doneOut,
  annotations: destructive,
  async run(input, tx) {
    found(await tx.aggregate('water_entry', { id: input.entryId }), 'water_entry', input.entryId, ['entryId']);
    await checkVersion(tx, 'water_entries', { id: input.entryId }, input.version, 'water_entry');
    tx.delete('water_entries', { id: input.entryId });
    return { notices: [] };
  },
});

// ── reading a day ─────────────────────────────────────────────────────────────

const dayEntryOut = z.object({
  id: z.string(),
  version: z.string(),
  at: z.string(),
  mealSlotId: z.string(),
  name: z.string(),
  foodId: z.string().nullable(),
  revision: z.number().nullable(),
  quantity: z.number(),
  portion: z.object({ label: z.string(), basisAmount: z.number() }).nullable(),
  origin: z.enum(ENTRY_ORIGIN_IDS),
  note: z.string(),
  values: nutrientOut,
});
const totalOut = z.object({ nutrient: z.string(), unit: z.string(), total: z.number(), missing: z.number(), reference: z.number().nullable(), referenceKind: z.string().nullable() });
const targetOut = z.object({ energyJ: z.number(), proteinG: z.number(), fatG: z.number(), carbohydrateG: z.number(), fibreG: z.number(), waterM3: z.number().nullable() });

/** The reference values for the user's basis and age (D-8) in the set they chose (ICMR-NIN 2020 unless chosen); a nutrient the set has no value for is "not entered". */
async function referencesFor(tx: BaseTx, d: string): Promise<Map<string, { amount: number; kind: string }>> {
  const out = new Map<string, { amount: number; kind: string }>();
  const p = await tx.aggregate('profile', {});
  const settings = await tx.aggregate('lifestyle_settings', {});
  const basis = p?.sex === 'female' || p?.sex === 'male' ? p.sex : settings?.calcBasis;
  if (!basis || !p?.birthDate) return out;
  const age = ageOnDay(p.birthDate, d);
  const set = settings?.referenceSet ?? 'icmr_nin_2020';
  for (const r of NUTRIENT_REFERENCES) if (r.set === set && r.sexBasis === basis && age >= r.ageFrom && age < r.ageTo) out.set(r.nutrientId, { amount: r.amount, kind: r.kind });
  return out;
}

/** Each day's steps from the preferred source (one truth per day, never a sum of sources), for days in [from, to]. */
async function stepsByDay(tx: BaseTx, from: string, to: string): Promise<Map<string, number>> {
  const [rows, sources, settings] = await Promise.all([tx.select('step_counts', { day: { gte: from, lte: to } }), tx.select('data_sources', {}, [['seq', 'asc']]), tx.aggregate('lifestyle_settings', {})]);
  const rank = rankFor('steps', settings?.sourcePreferences ?? [], sources);
  const byDay = new Map<string, { sourceId: string; steps: number }[]>();
  for (const r of rows) (byDay.get(r.day) ?? byDay.set(r.day, []).get(r.day)!).push({ sourceId: r.source_id, steps: r.steps });
  return new Map([...byDay].map(([d, xs]) => [d, preferredSteps(xs, rank)!.steps]));
}

async function dayView(tx: BaseTx, d: string) {
  const [entries, water, steps, status, plans, slotsLive] = await Promise.all([
    tx.aggregateList('food_entry', { day: d }, [['at', 'asc'], ['id', 'asc']]),
    tx.aggregates('water_entry', { day: d }, [['at', 'asc'], ['id', 'asc']]),
    stepsByDay(tx, d, d),
    dayKindOf(tx, d),
    tx.aggregates('nutrition_plan', { status: 'active', effective_from: { lte: d } }),
    shownMealSlots(tx),
  ]);
  const revs = await revisionsFor(tx, entries.flatMap((e) => (e.value.food ? [e.value.food] : [])));
  const scaledEntries = entries.map((e) => ({ e: e.value, version: String(e.root.version), n: entryNutrients(e.value, revs) }));
  const t = totals(scaledEntries.map((x) => x.n));
  const refs = await referencesFor(tx, d);
  const plan = planOn(plans, d);
  const workouts = await tx.select('workouts', { day: d, ended_at: { ne: null } });
  return {
    day: d,
    kind: status.kind,
    complete: countsAsComplete(status),
    // A day ends at its status's offset, else at its first entry's; a day nothing was written on ends once it has ended everywhere.
    fixed: isDayFixed(d, status.offset ?? (entries[0] ? offsetOf(entries[0].value.at) : WESTERNMOST_OFFSET_MIN), tx.now),
    target: plan ? plan.targets[status.kind] : null,
    planId: plan?.id ?? null,
    mealSlots: slotsLive.map((s) => ({ id: s.id, name: s.name, usualTime: s.usualTime, reminderTime: s.reminderTime })),
    entries: scaledEntries.map(({ e, version, n }) => ({
      id: e.id,
      version,
      at: e.at,
      mealSlotId: e.mealSlotId,
      name: entryName(e, revs),
      foodId: e.food?.id ?? null,
      revision: e.food?.revision ?? null,
      quantity: e.quantity,
      portion: e.portion,
      origin: e.origin,
      note: e.note,
      values: valuesOut(n),
    })),
    totals: NUTRIENTS.map((x) => ({ nutrient: x.id, unit: x.unit, total: t[x.id].total, missing: t[x.id].missing, reference: refs.get(x.id)?.amount ?? null, referenceKind: refs.get(x.id)?.kind ?? null })),
    waterM3: water.reduce((a, w) => a + w.volumeM3, 0),
    water: water.map((w) => ({ id: w.id, at: w.at, volumeM3: w.volumeM3 })),
    steps: steps.get(d) ?? null,
    // At the workout's own offset, as every other reader gives workout times (db/aggregates).
    workouts: workouts.map((w) => ({ id: w.id, startedAt: isoAtOffset(w.started_at, w.utc_offset_min), endedAt: w.ended_at === null ? null : isoAtOffset(w.ended_at, w.utc_offset_min) })),
  };
}

export const getDay = defineCommand({
  name: 'get_day',
  title: 'Get a day of food',
  description:
    "One day: every entry with its values, totals for every nutrient with how many entries had no value ('at least') and the reference value for the user (ICMR-NIN 2020 by default; absent when not entered), the day's kind (training, rest, fasting), whether it is complete or fixed, the target in force, meal slots, water, steps and the workouts that day.",
  ...reads,
  input: z.strictObject({ day }),
  output: z.object({
    day: z.string(),
    kind: z.enum(DAY_KINDS),
    complete: z.boolean(),
    fixed: z.boolean(),
    target: targetOut.nullable(),
    planId: z.string().nullable(),
    mealSlots: z.array(z.object({ id: z.string(), name: z.string(), usualTime: z.string().nullable(), reminderTime: z.string().nullable() })),
    entries: z.array(dayEntryOut),
    totals: z.array(totalOut),
    waterM3: z.number(),
    water: z.array(z.object({ id: z.string(), at: z.string(), volumeM3: z.number() })),
    steps: z.number().nullable(),
    workouts: z.array(z.object({ id: z.string(), startedAt: z.string(), endedAt: z.string().nullable() })),
  }),
  annotations: readOnly,
  async run(input, tx) {
    return dayView(tx, input.day);
  },
});

const SUMMARY_MAX_DAYS = 92;

export const getNutritionSummary = defineCommand({
  name: 'get_nutrition_summary',
  title: 'Get a nutrition summary',
  description:
    `A range of days (at most ${SUMMARY_MAX_DAYS}): each day’s energy, protein, fat, carbohydrate and fibre, kind, completeness and energy target; the averages over complete days; adherence (complete days within ${DIET.adherenceBand * 100}% of their energy target); each day’s steps (the preferred source’s count) and their mean over the expenditure window; nutrient coverage over the complete days (mean total, the reference, the share of entries with no value); with weekly, the expenditure estimate at the end of each week; and the expenditure estimate from the weight trend and the log over the ${ENERGY.expenditureWindowDays} days ending on toDay (with its ${ENERGY.expenditureInterval * 100}% range, or what it still needs). The estimate is in terms of the log: an under-report lowers it by the same amount.`,
  ...reads,
  input: z.strictObject({ fromDay: day, toDay: day, weekly: z.boolean().optional().describe('Also the expenditure estimate at the end of each week (7 days back from toDay) in the range.') }),
  output: z.object({ days: z.array(z.unknown()), averages: z.record(z.string(), z.number()).nullable(), adherence: z.object({ within: z.number(), of: z.number() }), nutrients: z.array(z.object({ nutrient: z.string(), unit: z.string(), meanTotal: z.number(), reference: z.number().nullable(), missingShare: z.number() })), weeks: z.array(z.object({ toDay: z.string(), expenditureJ: z.number().nullable(), lowJ: z.number().nullable(), highJ: z.number().nullable() })).nullable(), steps: z.object({ mean: z.number(), days: z.number(), windowDays: z.number() }).nullable(), expenditure: z.unknown() }),
  annotations: readOnly,
  async run(input, tx) {
    if (input.toDay < input.fromDay) throw new CommandError('invalid', 'toDay is before fromDay', { path: ['toDay'] });
    if (dayNumber(input.toDay) - dayNumber(input.fromDay) >= SUMMARY_MAX_DAYS) throw new CommandError('invalid', `At most ${SUMMARY_MAX_DAYS} days`, { path: ['toDay'] });
    const from = input.fromDay;
    const [entries, statuses, plans] = await Promise.all([
      tx.aggregates('food_entry', { day: { gte: from, lte: input.toDay } }),
      tx.aggregates('day_status', { day: { gte: from, lte: input.toDay } }),
      tx.aggregates('nutrition_plan', { status: 'active', effective_from: { lte: input.toDay } }),
    ]);
    const revs = await revisionsFor(tx, entries.flatMap((e) => (e.food ? [e.food] : [])));
    const byDay = new Map<string, Nutrients[]>();
    for (const e of entries) {
      const d = dayOf(e.at);
      (byDay.get(d) ?? byDay.set(d, []).get(d)!).push(entryNutrients(e, revs));
    }
    const statusOf = new Map(statuses.map((s) => [s.day, s]));
    // Nutrient coverage over the complete days (D-8): the mean total, the reference and how much of the food had no value.
    const coverage = NUTRIENTS.map((x) => ({ nutrient: x.id, unit: x.unit, total: 0, missing: 0, of: 0 }));
    const expFrom = addDays(input.toDay, -(ENERGY.expenditureWindowDays - 1));
    const steps = await stepsByDay(tx, from < expFrom ? from : expFrom, input.toDay);
    const days = [];
    for (let d = from; d <= input.toDay; d = addDays(d, 1)) {
      const t = totals(byDay.get(d) ?? []);
      const s = statusOf.get(d) ?? null;
      const complete = countsAsComplete(s);
      if (complete)
        for (const c of coverage) {
          const n = t[c.nutrient as NutrientId];
          c.total += n.total;
          c.missing += n.missing;
          c.of += n.of;
        }
      const plan = planOn(plans, d);
      // One rule for a day's kind (get_day's): its stored status, else what it starts as from the routine's plan.
      const kind: DayKind = s ? s.kind : (await dayKindOf(tx, d)).kind;
      days.push({ day: d, kind, complete, entries: t.energy_j.of, energyJ: t.energy_j.total, proteinG: t.protein_g.total, fatG: t.fat_g.total, carbohydrateG: t.carbohydrate_g.total, fibreG: t.fibre_g.total, targetEnergyJ: plan?.targets[kind].energyJ ?? null, steps: steps.get(d) ?? null });
    }
    const done = days.filter((d) => d.complete);
    const avg = (k: 'energyJ' | 'proteinG' | 'fatG' | 'carbohydrateG' | 'fibreG') => done.reduce((a, d) => a + d[k], 0) / done.length;
    const withTarget = done.filter((d) => d.targetEnergyJ != null);
    const exp = await estimateExpenditure(tx, input.toDay);
    const refs = await referencesFor(tx, input.toDay);
    const weeks = [];
    if (input.weekly)
      for (let end = input.toDay; end >= from; end = addDays(end, -7)) {
        const e = end === input.toDay ? exp : await estimateExpenditure(tx, end);
        weeks.unshift({ toDay: end, expenditureJ: e.ok ? e.value.energyJ : null, lowJ: e.ok ? e.value.lowJ : null, highJ: e.ok ? e.value.highJ : null });
      }
    // Steps beside the estimate (X-12): the mean over the estimate's own window, of the days that have a count.
    const windowSteps = [...steps].filter(([d]) => d >= expFrom).map(([, n]) => n);
    return {
      days,
      averages: done.length ? { energyJ: avg('energyJ'), proteinG: avg('proteinG'), fatG: avg('fatG'), carbohydrateG: avg('carbohydrateG'), fibreG: avg('fibreG'), days: done.length } : null,
      adherence: { within: withTarget.filter((d) => Math.abs(d.energyJ - d.targetEnergyJ!) <= DIET.adherenceBand * d.targetEnergyJ!).length, of: withTarget.length },
      nutrients: done.length ? coverage.map((c) => ({ nutrient: c.nutrient, unit: c.unit, meanTotal: c.total / done.length, reference: refs.get(c.nutrient)?.amount ?? null, missingShare: c.of ? c.missing / c.of : 0 })) : [],
      weeks: input.weekly ? weeks : null,
      steps: windowSteps.length ? { mean: windowSteps.reduce((a, b) => a + b, 0) / windowSteps.length, days: windowSteps.length, windowDays: ENERGY.expenditureWindowDays } : null,
      expenditure: exp.ok ? { energyJ: exp.value.energyJ, lowJ: exp.value.lowJ, highJ: exp.value.highJ, completeDays: exp.value.completeDays, weighInDays: exp.value.weighInDays } : { notYet: true, completeDays: exp.completeDays, weighInDays: exp.weighInDays, needs: exp.needs },
    };
  },
});

// ── targets ───────────────────────────────────────────────────────────────────

const dayTargetsInput = z.strictObject({
  energyJ: z.number().min(0).max(1e8),
  proteinG: z.number().min(0).max(2000),
  fatG: z.number().min(0).max(2000),
  carbohydrateG: z.number().min(0).max(5000),
  fibreG: z.number().min(0).max(500),
  waterM3: z.number().min(0).max(0.02).nullable().default(null),
});
const planOut = z.object({
  id: z.string(),
  version: z.string(),
  effectiveFrom: z.string(),
  phase: z.string(),
  rateKgPerWeek: z.number(),
  status: z.enum(['active', 'proposed']),
  targets: z.record(z.string(), targetOut),
  pinned: z.array(z.string()),
  proposedBy: z.string().nullable(),
  guard: z.object({
    energyFloorJ: z.number(),
    lossLineKgPerWeek: z.number(),
    confirmed: z.boolean(),
    reasons: z.array(z.enum(GUARD_REASONS)).describe('The guardrail lines (X-6) this plan is past further than the confirmation in force: what a proposed plan asks the user to confirm.'),
  }),
});
/** A design constant in joules as the kcal figure the design wrote ("7,700"). */
const kcalText = (j: number) => Math.round(j / KCAL).toLocaleString('en');

/** A judgement as the reads give it. */
const pick = (j: { needsConfirmation: boolean; reasons: GuardReason[] }) => ({ needsConfirmation: j.needsConfirmation, reasons: j.reasons });

const planView = (p: NutritionPlan, version: string, reasons: GuardReason[]) => ({
  id: p.id,
  version,
  effectiveFrom: p.effectiveFrom,
  phase: p.phase,
  rateKgPerWeek: p.rateKgPerWeek,
  status: p.status,
  targets: p.targets,
  pinned: p.pinned,
  proposedBy: p.proposedBy,
  guard: { energyFloorJ: p.energyFloorJ, lossLineKgPerWeek: p.lossLineKgPerWeek, confirmed: p.confirmed != null, reasons },
});

export const calculateTargets = defineCommand({
  name: 'calculate_targets',
  title: 'Calculate proposed targets',
  description:
    `The setup calculator (it saves nothing): from the latest weigh-in, height, age and calculation basis, resting energy (Mifflin–St Jeor, or Katch–McArdle with a body-fat reading from the last ${BODY.katchMcArdleMaxAgeDays} days) × the activity factor, plus the phase rate × ${kcalText(ENERGY.perKgJ)} kcal/kg ÷ 7, with protein g/kg, fat ${TARGETS.fatShare * 100}% of energy, carbohydrate the rest and fibre ${TARGETS.fibrePerKcal * 1000} g per 1,000 kcal. Shows each formula. Under ${TARGETS.adultAge} there is no cut and no deficit.`,
  ...reads,
  input: z.strictObject({
    day: day.describe("The user's local date the targets are for (required: Swole keeps no time zone); age is taken on it."),
    phase: z.enum(['cut', 'maintain', 'gain']),
    activityFactor: z.union(TARGETS.activityFactors.map((f) => z.literal(f)) as unknown as [z.ZodLiteral<1.2>, z.ZodLiteral<1.375>]).describe('1.2 sedentary, 1.375 light, 1.55 moderate, 1.725 very active, 1.9 extra active.'),
    rateKgPerWeek: z.number().min(-5).max(5).optional().describe(`Default: cut ${TARGETS.cutRateShare * 100}% of body weight a week, gain ${TARGETS.gainRateShare * 100}%.`),
    method: z.enum(['mifflin_st_jeor', 'katch_mcardle']).default('mifflin_st_jeor'),
    proteinPerKg: z.number().optional(),
  }),
  output: z.object({
    restingJ: z.number(),
    expenditureJ: z.number(),
    rateKgPerWeek: z.number(),
    targets: z.record(z.string(), targetOut),
    workings: z.array(z.string()),
    guard: z.object({ energyFloorJ: z.number(), lossLineKgPerWeek: z.number(), needsConfirmation: z.boolean(), reasons: z.array(z.enum(GUARD_REASONS)) }),
    katchMcArdleOffered: z.boolean().describe(`Whether Katch–McArdle can be used: a body-fat reading from the last ${BODY.katchMcArdleMaxAgeDays} days.`),
  }),
  annotations: readOnly,
  async run(input, tx) {
    const facts = await bodyFacts(tx, input.day);
    const [bf] = await tx.select('body_fat_readings', { at: { gte: new Date(Date.parse(tx.now) - BODY.katchMcArdleMaxAgeDays * DAY_MS).toISOString() } }, [['at', 'desc']], 1);
    let recentBodyFat: number | null = null;
    if (input.method === 'katch_mcardle') {
      if (!bf) throw new CommandError('invalid', `Katch–McArdle needs a body-fat reading from the last ${BODY.katchMcArdleMaxAgeDays} days`, { path: ['method'] });
      recentBodyFat = bf.fraction;
    }
    try {
      const p = proposePlan({ ...facts, activityFactor: input.activityFactor as 1.2, phase: input.phase, rateKgPerWeek: input.rateKgPerWeek, method: input.method, proteinPerKg: input.proteinPerKg, recentBodyFat });
      const lines = guardLines(facts.basis, mifflinStJeorJ(facts), facts.massKg);
      return { restingJ: p.restingJ, expenditureJ: p.expenditureJ, rateKgPerWeek: p.rateKgPerWeek, targets: p.targets, workings: p.workings, guard: { ...lines, ...pick(judgePlan(p, lines, null)) }, katchMcArdleOffered: !!bf };
    } catch (e) {
      if (e instanceof TargetRuleError) throw new CommandError('invalid', e.message, { path: [e.reason === 'protein_range' ? 'proteinPerKg' : e.reason === 'activity' ? 'activityFactor' : 'phase'], reason: e.reason });
      throw e;
    }
  },
});

export const getNutritionPlan = defineCommand({
  name: 'get_nutrition_plan',
  title: 'Get targets',
  description: "The plan in force on a day (the user's local date: required, Swole keeps no time zone), proposed plans waiting for the user to confirm in the app, and the plan history.",
  ...reads,
  input: z.strictObject({ day }),
  output: z.object({ current: planOut.nullable(), proposed: z.array(planOut), history: z.array(planOut) }),
  annotations: readOnly,
  async run(input, tx) {
    const all = await tx.aggregateList('nutrition_plan', {}, [['effective_from', 'desc'], ['id', 'asc']]);
    const current = planOn(all.map((x) => x.value), input.day);
    // Each plan judged against the lines it was saved with and the confirmation in force for it (one rule with set_nutrition_plan).
    const views = new Map<string, ReturnType<typeof planView>>();
    for (const x of all) {
      const confirmed = await confirmationFor(tx, x.value);
      const { reasons } = judgePlan(x.value, { energyFloorJ: x.value.energyFloorJ, lossLineKgPerWeek: x.value.lossLineKgPerWeek }, confirmed);
      views.set(x.value.id, planView(x.value, String(x.root.version), reasons));
    }
    return {
      current: current ? views.get(current.id)! : null,
      proposed: all.filter((x) => x.value.status === 'proposed').map((x) => views.get(x.value.id)!),
      history: all.filter((x) => x.value.status === 'active').map((x) => views.get(x.value.id)!),
    };
  },
});

/** The expenditure estimate (D-7) for the window ending on `toDay`, from the log and the weigh-ins. */
async function estimateExpenditure(tx: BaseTx, toDay: string) {
  const from = addDays(toDay, -(ENERGY.expenditureWindowDays - 1));
  const [entries, statuses, weighIns] = await Promise.all([
    tx.aggregates('food_entry', { day: { gte: from, lte: toDay } }),
    tx.aggregates('day_status', { day: { gte: from, lte: toDay } }),
    tx.select('weigh_ins', { day: { gte: from, lte: toDay } }),
  ]);
  const revs = await revisionsFor(tx, entries.flatMap((e) => (e.food ? [e.food] : [])));
  const energy = new Map<string, Nutrients[]>();
  for (const e of entries) (energy.get(dayOf(e.at)) ?? energy.set(dayOf(e.at), []).get(dayOf(e.at))!).push(entryNutrients(e, revs));
  const statusOf = new Map(statuses.map((x) => [x.day, x]));
  const intake = [];
  for (let d = from; d <= toDay; d = addDays(d, 1)) intake.push({ day: d, energyJ: totals(energy.get(d) ?? []).energy_j.total, complete: countsAsComplete(statusOf.get(d) ?? null) });
  return expenditure(intake, dailyWeights(weighIns.map((w) => ({ day: String(w.day), at: w.at, massKg: w.mass_kg }))), toDay);
}

/**
 * Under 18 (X-6, O-14): no cut, no loss and no deficit. A deficit is training or rest energy below
 * what the user spends: the expenditure estimate up to the day before the plan starts once there is
 * one, else the starting expenditure (resting × the activity factor from lifestyle settings), which a
 * minor's plan therefore needs. Fasting-day targets are a fast by choice and are not checked (O7).
 */
async function refuseMinorDeficit(tx: BaseTx, p: { rateKgPerWeek: number; targets: PlanTargets; effectiveFrom: string; phase: string }, facts: BodyFacts) {
  if (!(await isMinorOn(tx, p.effectiveFrom))) return;
  if (p.phase === 'cut' || p.rateKgPerWeek < 0) throw new CommandError('invalid', 'No cut or loss target under 18', { path: ['phase'], reason: 'minor' });
  const est = await estimateExpenditure(tx, addDays(p.effectiveFrom, -1));
  let spendJ: number;
  let what: string;
  if (est.ok) {
    spendJ = est.value.energyJ;
    what = 'the expenditure estimate';
  } else {
    const factor = (await tx.aggregate('lifestyle_settings', {}))?.activityFactor;
    if (factor == null) throw new CommandError('invalid', 'Under 18 a plan is checked against expenditure: set an activity factor in lifestyle settings first', { path: ['targets'], reason: 'facts_missing', missing: ['activity factor'] });
    spendJ = mifflinStJeorJ(facts) * factor;
    what = `starting expenditure (resting × ${factor})`;
  }
  const low = Math.min(p.targets.training.energyJ, p.targets.rest.energyJ);
  if (low < spendJ) throw new CommandError('invalid', `No deficit under 18: training and rest energy must be at least ${what}, ${Math.round(spendJ / KCAL)} kcal`, { path: ['targets'], reason: 'minor_deficit' });
}

/**
 * The user's confirmation in force for a plan (X-6, lifestyle 2.6: "changes within the confirmed range
 * don't need a new confirmation"): the plan's own, else that of the latest confirmed active plan
 * starting on or before it. One rule with app.check_nutrition_plan, which refuses an active plan past
 * the line and past this confirmation. Confirmations are only ever written by the app
 * (confirm_nutrition_plan; the confirmed columns' writers), so an agent carries one forward without
 * copying it.
 */
async function confirmationFor(tx: BaseTx, p: { id: string | null; effectiveFrom: string; confirmed: NutritionPlan['confirmed'] }): Promise<Confirmation | null> {
  if (p.confirmed) return { energyFloorJ: p.confirmed.energyFloorJ, lossKgPerWeek: p.confirmed.lossKgPerWeek };
  const earlier = (await tx.aggregates('nutrition_plan', { status: 'active', effective_from: { lte: p.effectiveFrom } })).filter((q) => q.confirmed && q.id !== p.id);
  const latest = earlier.sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : a.effectiveFrom > b.effectiveFrom ? -1 : 0))[0];
  return latest?.confirmed ? { energyFloorJ: latest.confirmed.energyFloorJ, lossKgPerWeek: latest.confirmed.lossKgPerWeek } : null;
}

/** The plan as judged against the guardrail now (lines from the latest weigh-in and resting energy) and the confirmation in force. */
async function judged(tx: BaseTx, p: { rateKgPerWeek: number; targets: PlanTargets; effectiveFrom: string; phase: string }, confirmed: Confirmation | null) {
  const facts = await bodyFacts(tx, p.effectiveFrom);
  await refuseMinorDeficit(tx, p, facts);
  const lines = guardLines(facts.basis, mifflinStJeorJ(facts), facts.massKg);
  return { lines, judgement: judgePlan(p, lines, confirmed) };
}

export const setNutritionPlan = defineCommand({
  name: 'set_nutrition_plan',
  title: 'Set or propose targets',
  description:
    `Sets daily targets from a day on (past days keep theirs): the phase (cut, maintain, gain) with its weekly rate (kg/week, negative for loss) and energy (J), protein, fat, carbohydrate, fibre (g) and water (m³) for training, rest and fasting days, and pinned nutrients. A plan below the energy floor (the higher of ${kcalText(TARGETS.energyFloorJ.female)} kcal female / ${kcalText(TARGETS.energyFloorJ.male)} kcal male basis and resting energy) or losing faster than ${TARGETS.lossLineShare * 100}% of body weight a week is saved as proposed and takes effect only when the user confirms it in the app; the result says so with a notice — tell the user. Under ${TARGETS.adultAge} there is no cut and no loss.`,
  ...writes,
  input: z.strictObject({
    effectiveFrom: day,
    phase: z.enum(['cut', 'maintain', 'gain']),
    rateKgPerWeek: z.number().min(-5).max(5),
    targets: z.strictObject({ training: dayTargetsInput, rest: dayTargetsInput, fasting: dayTargetsInput }),
    pinned: z.array(z.enum(NUTRIENT_IDS)).max(NUTRIENT_IDS.length).default([]),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: z.object({ plan: z.object({ id: z.string(), version: z.string(), status: z.enum(['active', 'proposed']) }), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    if (input.phase === 'cut' && input.rateKgPerWeek >= 0) throw new CommandError('invalid', 'A cut loses weight: rateKgPerWeek must be negative', { path: ['rateKgPerWeek'] });
    if (input.phase === 'gain' && input.rateKgPerWeek <= 0) throw new CommandError('invalid', 'A gain adds weight: rateKgPerWeek must be positive', { path: ['rateKgPerWeek'] });
    // The active plan that starts the same day is replaced in place (it keeps its own confirmation).
    const [sameDay] = await tx.aggregateList('nutrition_plan', { status: 'active', effective_from: input.effectiveFrom });
    const confirmation = await confirmationFor(tx, { id: sameDay?.value.id ?? null, effectiveFrom: input.effectiveFrom, confirmed: sameDay?.value.confirmed ?? null });
    const { lines, judgement } = await judged(tx, input, confirmation);
    const status: 'active' | 'proposed' = judgement.needsConfirmation ? 'proposed' : 'active';
    const existing = status === 'active' ? sameDay : undefined;
    const plan: NutritionPlan = {
      id: existing?.value.id ?? tx.uuid(),
      effectiveFrom: input.effectiveFrom,
      phase: input.phase,
      rateKgPerWeek: input.rateKgPerWeek,
      status,
      energyFloorJ: lines.energyFloorJ,
      lossLineKgPerWeek: lines.lossLineKgPerWeek,
      confirmed: existing?.value.confirmed ?? null,
      proposedBy: tx.actor.kind === 'agent' ? tx.actor.name.slice(0, 80) : null,
      createdAt: tx.now,
      targets: input.targets,
      pinned: input.pinned,
    };
    await tx.put('nutrition_plan', existing?.value ?? null, plan);
    if (status === 'proposed')
      tx.notice({
        code: 'needs_confirmation',
        message: `This plan is past the health guardrail (${judgement.reasons.map((r) => (r === 'energy_floor' ? 'energy below the floor' : `loss faster than ${TARGETS.lossLineShare * 100}% of body weight a week`)).join(' and ')}). It is saved as proposed: the user must confirm it in the Swole app before it takes effect.`,
        detail: { reasons: judgement.reasons },
      });
    return { plan: { id: plan.id, version: tx.newVersion(), status }, notices: [] };
  },
});

export const confirmNutritionPlan = defineCommand({
  name: 'confirm_nutrition_plan',
  title: 'Confirm a proposed plan',
  description: 'The user confirms a plan past the guardrail in the app (X-6): it becomes active from its day, replacing an active plan that starts the same day.',
  ...appOnly,
  input: z.strictObject({ planId: z.uuid() }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    const p = found(await tx.aggregate('nutrition_plan', { id: input.planId }), 'nutrition_plan', input.planId, ['planId']);
    if (p.status !== 'proposed') throw new CommandError('conflict', 'This plan is not waiting for a confirmation', { path: ['planId'], reason: 'not_proposed' });
    const { judgement } = await judged(tx, p, null);
    const [same] = await tx.aggregates('nutrition_plan', { status: 'active', effective_from: p.effectiveFrom });
    if (same && same.id !== p.id) tx.delete('nutrition_plans', { id: same.id });
    await tx.put('nutrition_plan', p, { ...p, status: 'active', confirmed: { at: tx.now, ...judgement.confirms } });
    return { notices: [] };
  },
});

export const deleteNutritionPlan = defineCommand({
  name: 'delete_nutrition_plan',
  title: 'Delete a plan',
  description: 'Deletes a plan (a proposal the user declined, or a plan set by mistake). Days it covered fall back to the plan before it.',
  ...writes,
  input: z.strictObject({ planId: z.uuid(), version: optionalVersionSchema, idempotencyKey: idempotencyKeySchema }),
  output: doneOut,
  annotations: destructive,
  async run(input, tx) {
    found(await tx.aggregate('nutrition_plan', { id: input.planId }), 'nutrition_plan', input.planId, ['planId']);
    await checkVersion(tx, 'nutrition_plans', { id: input.planId }, input.version, 'nutrition_plan');
    tx.delete('nutrition_plans', { id: input.planId });
    return { notices: [] };
  },
});

// ── settings and meal slots (app) ─────────────────────────────────────────────

export const updateMealSlots = defineCommand({
  name: 'update_meal_slots',
  title: 'Change your meal slots',
  description: 'Sets the meal slots in order (rename, move, add; sehri at 4 am, iftar). A slot left out is archived; its entries keep it.',
  ...appOnly,
  input: z.strictObject({
    slots: z.array(z.strictObject({ id: z.uuid().optional(), name: textInput('meal_slots', 'name'), usualTime: localTimeSchema.nullable().default(null) })).min(1).max(12),
  }),
  output: z.object({ slots: z.array(z.object({ id: z.string() })), notices: z.array(noticeSchema) }),
  annotations: write,
  async run(input, tx) {
    const live = await tx.aggregateList('meal_slot', { archived_at: null });
    const keys = assignPositions(
      input.slots.map((s) => s.id ?? ''),
      new Map(live.map((x) => [x.value.id, x.value.position])),
    );
    const out = [];
    for (const [i, s] of input.slots.entries()) {
      const prev = s.id ? live.find((x) => x.value.id === s.id)?.value ?? null : null;
      if (s.id && !prev) throw new CommandError('not_found', `No meal slot with id ${s.id}`, { path: ['slots', i, 'id'] });
      const id = s.id ?? tx.uuid();
      // A slot keeps its reminder (set_meal_reminder sets it); a new one starts without.
      await tx.put('meal_slot', prev, { id, name: s.name, usualTime: s.usualTime, position: keys[i]!, reminderTime: prev?.reminderTime ?? null });
      out.push({ id });
    }
    for (const x of live) if (!input.slots.some((s) => s.id === x.value.id)) tx.update('meal_slots', { id: x.value.id }, { archived_at: tx.now });
    return { slots: out, notices: [] };
  },
});

export const setMealReminder = defineCommand({
  name: 'set_meal_reminder',
  title: 'Set a meal slot’s reminder',
  description: 'Turns a meal slot’s meal-logging reminder on at a local time, or off with null (X-11). One reminder per slot; it skips a day once that slot has food or the day is complete. The starting slots are made if none exist yet.',
  ...appOnly,
  input: z.strictObject({ mealSlotId: z.uuid(), reminderTime: localTimeSchema.nullable() }),
  output: doneOut,
  annotations: write,
  async run(input, tx) {
    // The day view shows the starting slots before any is made: naming one makes them, as logging a meal does.
    const slot = (await mealSlots(tx)).find((x) => x.id === input.mealSlotId);
    if (!slot) throw new CommandError('not_found', `No meal slot with id ${input.mealSlotId}`, { entity: 'meal_slot', id: input.mealSlotId, path: ['mealSlotId'] });
    if (slot.reminderTime === input.reminderTime) return { notices: [] };
    // One column of the slot (it may have been made a moment ago, in this same change).
    tx.update('meal_slots', { id: slot.id }, { reminder_time: timeCol(input.reminderTime) });
    return { notices: [] };
  },
});

export const updateLifestyleSettings = defineCommand({
  name: 'update_lifestyle_settings',
  title: 'Change lifestyle settings',
  description: 'Diet type, calculation basis, activity factor, step target, sleep need, measurement cadence, hide numbers, glass and bottle sizes, protein per meal, rate window, cycle markers, "a workout makes it a training day", work days, tracked sites, preferred sources and reminders. Only what is sent changes.',
  ...appOnly,
  input: z.strictObject({
    dietType: z.enum(DIET_TYPES).nullable().optional(),
    calcBasis: z.enum(['female', 'male']).nullable().optional(),
    activityFactor: z.union(TARGETS.activityFactors.map((f) => z.literal(f)) as unknown as [z.ZodLiteral<1.2>, z.ZodLiteral<1.375>]).nullable().optional(),
    stepTarget: z.number().int().min(0).max(100000).nullable().optional(),
    sleepNeedS: z.number().int().min(0).max(86400).nullable().optional(),
    measurementCadenceDays: z.number().int().min(1).max(366).nullable().optional(),
    hideNumbers: z.boolean().optional(),
    glassM3: z.number().gt(0).max(0.005).nullable().optional(),
    bottleM3: z.number().gt(0).max(0.005).nullable().optional(),
    proteinPerMealG: z.number().min(0).max(500).nullable().optional(),
    rateWindowDays: z.union([z.literal(14), z.literal(28)]).optional(),
    cycleMarkersEnabled: z.boolean().optional(),
    workoutMakesTrainingDay: z.boolean().optional(),
    referenceSet: z.enum(REFERENCE_SETS).optional().describe('The nutrient reference set day totals are shown against: icmr_nin_2020 (default), us_dri, eu_drv.'),
    workDays: z.array(z.number().int().min(1).max(7)).max(7).optional(),
    trackedSites: z.array(z.strictObject({ siteId: z.string(), side: z.enum(['none', 'left', 'right']), pose: z.enum(['none', 'relaxed', 'flexed']) })).max(40).optional(),
    sourcePreferences: z.array(z.strictObject({ dataKind: z.string(), sourceId: z.uuid() })).max(20).optional(),
    reminders: z.array(z.strictObject({ kind: z.string(), enabled: z.boolean(), localTime: localTimeSchema.nullable() })).max(10).optional(),
  }),
  output: doneOut,
  annotations: write,
  coalesceKey: (i) => `lifestyle_settings:${Object.keys(i).sort().join(',')}`,
  async run(input, tx) {
    const cur = (await tx.aggregate('lifestyle_settings', {}))!;
    const defined = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
    if (input.workDays) defined.workDays = [...new Set(input.workDays)].sort((a, b) => a - b);
    await tx.put('lifestyle_settings', cur, { ...cur, ...defined });
    return { notices: [] };
  },
});

export const DIET_COMMANDS = [
  findFoods,
  getFood,
  createFood,
  updateFood,
  deleteFood,
  restoreFood,
  applyFoodToPast,
  logFood,
  updateFoodEntry,
  deleteFoodEntry,
  copyMeal,
  copyDay,
  createSavedMeal,
  updateSavedMeal,
  deleteSavedMeal,
  logSavedMeal,
  createStack,
  updateStack,
  deleteStack,
  logStack,
  setDayStatus,
  logWater,
  deleteWaterEntry,
  getDay,
  getNutritionSummary,
  calculateTargets,
  getNutritionPlan,
  setNutritionPlan,
  confirmNutritionPlan,
  deleteNutritionPlan,
  updateMealSlots,
  setMealReminder,
  updateLifestyleSettings,
];

