/** Old food logs, own meals and weigh-ins as Swole's (docs/features/swolegpt-import.md). */
import { KCAL, dateKeyAt, epochAt, measured, type BodyMeasurement, type Food, type FoodEntry, type NutrientId, type Nutrients } from '@swole/shared';
import { nameOf, readable, stepwise, type Note, type Run, type Steps } from './common.js';
import { saved } from './exercises.js';
import { NUTRIENT_NAMES, OUTCOMES, type OldAccount, type OldFoodEntry, type OldNutrient, type OldNutrients } from './input.js';

const FOOD_NAME_MOST = 120;
const PORTION_MOST = 40;

/** Whom the numbers of a food copied from a published table are owed to. */
const CREDITS: Record<OldFoodEntry['food']['sourceId'], string | null> = {
  'usda-foundation': 'U.S. Department of Agriculture, FoodData Central, Foundation Foods, April 2026. CC0.',
  'usda-sr-legacy': 'U.S. Department of Agriculture, FoodData Central, SR Legacy, April 2018. CC0.',
  'cnf-2026': 'Health Canada, Canadian Nutrient File, 2026. Open Government Licence Canada 2.0.',
  'cofid-2021': 'Public Health England, McCance and Widdowson’s Composition of Foods Integrated Dataset, 2021. Open Government Licence 3.0.',
  'afcd-r3': 'Food Standards Australia New Zealand, Australian Food Composition Database, Release 3. CC BY-SA 3.0 AU.',
  'swiss-7.1': 'Federal Food Safety and Veterinary Office, Swiss Food Composition Database, version 7.1.',
  'bls-4.0': 'Max Rubner-Institut, Bundeslebensmittelschlüssel, version 4.0, 2025. CC BY 4.0.',
  custom: null,
};

/** Values per 100 g in Swole's names and units: energy in joules, the rest as they are. */
export function nutrientsOf(old: OldNutrients, note: Note, where: string): Nutrients {
  const out: Partial<Record<NutrientId, number>> = {};
  for (const [key, v] of Object.entries(old) as [OldNutrient, number | null][]) {
    if (v == null) continue;
    const id = NUTRIENT_NAMES[key];
    if (id === null) note('ash', `${where}.${key}`, v, null);
    else out[id] = key === 'energy_kcal' ? v * KCAL : v;
  }
  return out;
}

const near = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null ? a == null && b == null : Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b)));
const same = (a: Nutrients, b: Nutrients) => ([...new Set([...Object.keys(a), ...Object.keys(b)])] as NutrientId[]).every((k) => near(a[k], b[k]));

/** Swole's list keeps six digits of each value, so an old one is the same food when it rounds to them. */
const asListed = (values: Nutrients): Nutrients => Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v == null ? v : measured(v)]));

function ownFood(run: Run, o: { id: string; name: string; values: Nutrients; credit: string | null; at: string; portions: Food['portions'] }): Food {
  return {
    id: o.id,
    kind: 'food',
    barcode: null,
    sourceId: 'own',
    sourceRef: null,
    updatedAt: o.at,
    current: { revision: 1, name: o.name, brand: null, basisAmount: 100, basisUnit: 'g', yieldG: null, servings: null, values: o.values, ingredients: [], createdAt: o.at, sourceNote: o.credit },
    portions: o.portions,
  };
}

export function* foodsOf(run: Run, account: OldAccount): Steps<{ foods: Food[]; entries: FoodEntry[] }> {
  const foods = new Map<string, Food>();
  const meals = new Map<string, Food>();
  for (const m of saved(account.meals)) {
    const id = run.id('meal', m.id);
    // One an earlier import made: its first revision, which entries point at, never changes. What changed was listed then.
    const there = run.to.already.has(id);
    const note: Note = there ? () => {} : run.on('meal', m.id);
    run.keptBack(m, OUTCOMES.meal, note);
    const food = ownFood(run, {
      id,
      name: nameOf(m.name, FOOD_NAME_MOST, 'Meal', note, 'name'),
      values: nutrientsOf(m.nutrientsPer100g, note, 'nutrientsPer100g'),
      credit: null,
      at: run.changedAt(m.updatedAt, note),
      portions: (m.measures ?? []).map((p, i) => ({ id: run.id('meal portion', m.id, i), measureId: null, label: nameOf(p.label, PORTION_MOST, 'Portion', note, `measures.${i}.label`), basisAmount: p.grams })),
    });
    meals.set(m.id, food);
    if (!there) foods.set(run.became('meal', m.id, id), food);
  }

  const inOrder = saved(account.foodLog).sort((a, b) => a.updatedAt - b.updatedAt || (a.id < b.id ? -1 : 1));
  const entries = yield* stepwise(inOrder, (e): FoodEntry[] => {
    const entry = run.id('food entry', e.id);
    if (run.to.already.has(entry)) return [];
    const note = run.on('food entry', e.id);
    if (e.day < '1970-01-01' || e.day > run.today) return note('food-day', 'day', e, null), [];
    const values = nutrientsOf(e.nutrientsPer100g, note, 'nutrientsPer100g');
    const name = nameOf(e.food.name, FOOD_NAME_MOST, 'Food', note, 'food.name');
    const listed = e.food.sourceId === 'custom' ? null : run.to.food(e.food.id);
    const meal = e.food.sourceId === 'custom' ? meals.get(e.food.id) : undefined;
    let food: { id: string; revision: number };
    if (listed && same(listed.values, asListed(values))) {
      food = { id: listed.id, revision: listed.revision };
      if (listed.name !== name) note('food-name', 'food.name', name, listed.name);
    }
    else if (meal && meal.current.name === name && same(meal.current.values, values)) food = { id: meal.id, revision: 1 };
    else {
      // One food for each different set of values it was logged with: what was eaten never changes.
      const id = run.id('logged food', e.food.id, e.food.name, JSON.stringify(Object.entries(values).sort(([a], [b]) => (a < b ? -1 : 1))));
      if (!foods.has(id) && !run.to.already.has(id)) foods.set(id, ownFood(run, { id, name, values, credit: CREDITS[e.food.sourceId], at: run.changedAt(e.updatedAt), portions: [] }));
      food = { id, revision: 1 };
      note('food-own', 'food', readable(e.food.name), id);
    }

    if (e.portion && !near(e.portion.quantity * e.portion.gramsPerUnit, e.grams)) note('food-portion', 'grams', e.grams, e.portion.quantity * e.portion.gramsPerUnit);
    const slot = run.to.meals[e.meal];
    let at = e.loggedAt;
    if (!run.past(at) || dateKeyAt(at, run.to.timeZone) !== e.day) {
      const [h, min] = (slot.usualTime ?? '12:00').split(':').map(Number) as [number, number];
      // Today's dinner logged this morning: it can't be later than now.
      at = Math.min(epochAt(e.day, h * 60 + min, run.to.timeZone), run.to.now);
      note('food-time', 'loggedAt', e.loggedAt, run.iso(at));
    }
    return [
      {
        id: run.became('food entry', e.id, entry),
        at: run.iso(at),
        mealSlotId: slot.id,
        food,
        quantity: e.portion ? e.portion.quantity : e.grams,
        portion: e.portion ? { label: nameOf(e.portion.label, PORTION_MOST, 'Portion', note, 'portion.label'), basisAmount: e.portion.gramsPerUnit } : null,
        quickLabel: null,
        quick: null,
        origin: 'search',
        stackId: null,
        savedMealId: null,
        note: '',
      },
    ];
  });
  return { foods: [...foods.values()], entries };
}

/** The weigh-ins that move now. */
export function weightsOf(run: Run, account: OldAccount): BodyMeasurement[] {
  const days = new Set(run.to.weighIns.filter((w) => !run.to.already.has(w.id)).map((w) => dateKeyAt(Date.parse(w.at), run.to.timeZone)));
  return saved(account.weights).flatMap((m): BodyMeasurement[] => {
    const id = run.id('weight', m.id);
    if (run.to.already.has(id)) return [];
    const note = run.on('weight', m.id);
    if (!run.past(m.recordedAt)) return note('weight-date', 'recordedAt', m, null), [];
    if (m.value < 20) return note('body-weight-left', 'value', m, null), [];
    if (days.has(dateKeyAt(m.recordedAt, run.to.timeZone))) return note('weight-there', 'value', m, null), [];
    run.became('weight', m.id, id);
    return [{ id, at: run.iso(m.recordedAt), kind: 'weight', side: 'none', pose: 'none', value: m.value, method: 'manual', sourceId: run.to.weightSource, externalId: id, note: '' }];
  });
}
