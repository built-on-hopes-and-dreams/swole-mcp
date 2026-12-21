/**
 * Nutrient arithmetic (lifestyle 2.4 "one nutrient shape", principle 3 "missing is not zero").
 *
 * Every food revision carries values per `basisAmount` of its `basisUnit` (100 g, 100 ml or 1 unit).
 * An entry eats `amount` of that unit: `quantity` portions of `portionBasisAmount` each, or
 * `quantity` basis units when no portion was used. One formula everywhere:
 * value × amount ÷ basisAmount. A nutrient a food doesn't list stays unknown, and a total with
 * unknown parts says how many entries it is missing ("at least").
 */
import { NUTRIENT_IDS, type NutrientId } from './nutrients.ts';
import { DIET } from '../lifestyle-constants.ts';

export type Nutrients = Partial<Record<NutrientId, number | null>>;

export interface Basis {
  basisAmount: number;
  basisUnit: 'g' | 'ml' | 'unit';
}

/** How much of the basis unit an entry eats. */
export const entryAmount = (e: { quantity: number; portionBasisAmount: number | null }): number => e.quantity * (e.portionBasisAmount ?? 1);

/** The nutrients of `amount` basis units of a food. Unknown stays absent. */
export function scaled(values: Nutrients, basis: Basis, amount: number): Nutrients {
  const out: Nutrients = {};
  const k = amount / basis.basisAmount;
  for (const id of NUTRIENT_IDS) {
    const v = values[id];
    if (v != null) out[id] = v * k;
  }
  return out;
}

export interface NutrientTotal {
  /** Sum over the entries that list it. */
  total: number;
  /** Entries without a value for it: the total is "at least" when above 0. */
  missing: number;
  /** Entries counted. */
  of: number;
}

export type Totals = Record<NutrientId, NutrientTotal>;

/** Totals of a list of scaled entries, with each nutrient's coverage. */
export function totals(entries: readonly Nutrients[]): Totals {
  const out = {} as Totals;
  for (const id of NUTRIENT_IDS) {
    let total = 0;
    let missing = 0;
    for (const e of entries) {
      const v = e[id];
      if (v == null) missing++;
      else total += v;
    }
    out[id] = { total, missing, of: entries.length };
  }
  return out;
}

export interface RecipeIngredient extends Basis {
  values: Nutrients;
  /** In the ingredient's basis unit. */
  amount: number;
  /**
   * Nutrient retention after cooking, per nutrient (0–1), from a published retention table; absent =
   * 1 (no loss known). Never applied to energy or macronutrients.
   */
  retention?: Partial<Record<NutrientId, number>>;
}

/**
 * A recipe's values for its own basis (D-2): the sum of its ingredients, per 100 g of the cooked
 * yield when the pot was weighed (`yieldG`), else per serving (`servings`, basis 1 unit). Cooking
 * changes weight (rice and dal take up water, frying takes up oil), so per-100 g values come from
 * the cooked weight, never the raw sum. A nutrient missing from any ingredient is unknown for the
 * recipe (a partial sum would read as complete).
 */
export function recipeValues(ings: readonly RecipeIngredient[], o: { yieldG: number } | { servings: number }): { values: Nutrients; basis: Basis } {
  const sum: Nutrients = {};
  for (const id of NUTRIENT_IDS) {
    let t = 0;
    let known = ings.length > 0;
    for (const i of ings) {
      const v = i.values[id];
      if (v == null) {
        known = false;
        break;
      }
      t += (v * i.amount * (i.retention?.[id] ?? 1)) / i.basisAmount;
    }
    if (known) sum[id] = t;
  }
  // The weight cooking lost (or took up) is water (the standard recipe calculation): the cooked
  // weight minus the raw weight comes off (or onto) the water, when every ingredient was weighed.
  if ('yieldG' in o && sum.water_g != null && ings.every((i) => i.basisUnit === 'g')) sum.water_g = Math.max(0, sum.water_g + o.yieldG - rawMassG(ings));
  if ('yieldG' in o) return { values: scaled(sum, { basisAmount: o.yieldG, basisUnit: 'g' }, DIET.foodBasisAmount), basis: { basisAmount: DIET.foodBasisAmount, basisUnit: 'g' } };
  return { values: scaled(sum, { basisAmount: o.servings, basisUnit: 'unit' }, 1), basis: { basisAmount: 1, basisUnit: 'unit' } };
}

/** Grams of raw ingredients (those weighed in grams), the yield's starting point. */
export const rawMassG = (ings: readonly RecipeIngredient[]): number => ings.filter((i) => i.basisUnit === 'g').reduce((a, i) => a + i.amount, 0);

/**
 * Protein per meal (D-10): each meal slot's protein as a total over the entries that state it, with
 * how many entries don't (missing is never zero: the total is then "at least"), as `totals` does for a day.
 */
export function proteinByMeal(entries: readonly { mealSlotId: string; nutrients: Nutrients }[]): Map<string, NutrientTotal> {
  const bySlot = new Map<string, Nutrients[]>();
  for (const e of entries) (bySlot.get(e.mealSlotId) ?? bySlot.set(e.mealSlotId, []).get(e.mealSlotId)!).push(e.nutrients);
  return new Map([...bySlot].map(([slot, ns]) => [slot, totals(ns).protein_g]));
}

/** Share of a reference value (D-8), or null without a reference. */
export const shareOfReference = (total: number, reference: number | null | undefined): number | null => (reference ? total / reference : null);
