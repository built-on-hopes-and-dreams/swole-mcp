/**
 * Nutrients (lifestyle 2.2, 2.5; build spec §2 section 10). One entry per nutrient column of
 * `app.food_revisions` and `app.food_entry_quick_values`: the unit is part of the key, values are per
 * the food's basis amount, and null means "not measured". Energy is in joules (ADR 0007); nutrient
 * masses keep their dictionary unit so a value reads the same to people and agents (ADR 0047).
 * Order = column order; people read them in the order of NUTRIENT_GROUPS (ADR 0094). Never rename a key; add one at
 * the end, and to its group.
 * Ported from swole-gpt's nutrient dictionary (its omega-3 and omega-6 totals: the source tables carry
 * no ALA/EPA/DHA split), energy in J, plus added sugars (labels) and caffeine.
 */
export type NutrientUnit = 'J' | 'g' | 'mg' | 'ug';

export interface NutrientDef {
  id: string;
  label: string;
  unit: NutrientUnit;
}

const n = <const I extends string>(id: I, label: string, unit: NutrientUnit) => ({ id, label, unit }) as const;

export const NUTRIENTS = [
  n('energy_j', 'Energy', 'J'),
  n('protein_g', 'Protein', 'g'),
  n('fat_g', 'Fat', 'g'),
  n('saturated_fat_g', 'Saturated fat', 'g'),
  n('monounsaturated_fat_g', 'Monounsaturated fat', 'g'),
  n('polyunsaturated_fat_g', 'Polyunsaturated fat', 'g'),
  n('trans_fat_g', 'Trans fat', 'g'),
  n('cholesterol_mg', 'Cholesterol', 'mg'),
  n('carbohydrate_g', 'Carbohydrate', 'g'),
  n('sugars_g', 'Sugars', 'g'),
  n('added_sugars_g', 'Added sugars', 'g'),
  n('fibre_g', 'Fibre', 'g'),
  n('alcohol_g', 'Alcohol', 'g'),
  n('water_g', 'Water', 'g'),
  n('sodium_mg', 'Sodium', 'mg'),
  n('potassium_mg', 'Potassium', 'mg'),
  n('calcium_mg', 'Calcium', 'mg'),
  n('iron_mg', 'Iron', 'mg'),
  n('magnesium_mg', 'Magnesium', 'mg'),
  n('phosphorus_mg', 'Phosphorus', 'mg'),
  n('zinc_mg', 'Zinc', 'mg'),
  n('copper_mg', 'Copper', 'mg'),
  n('manganese_mg', 'Manganese', 'mg'),
  n('selenium_ug', 'Selenium', 'ug'),
  n('iodine_ug', 'Iodine', 'ug'),
  n('vitamin_a_ug', 'Vitamin A', 'ug'),
  n('vitamin_c_mg', 'Vitamin C', 'mg'),
  n('vitamin_d_ug', 'Vitamin D', 'ug'),
  n('vitamin_e_mg', 'Vitamin E', 'mg'),
  n('vitamin_k_ug', 'Vitamin K', 'ug'),
  n('thiamin_mg', 'Thiamin (B1)', 'mg'),
  n('riboflavin_mg', 'Riboflavin (B2)', 'mg'),
  n('niacin_mg', 'Niacin (B3)', 'mg'),
  n('pantothenic_acid_mg', 'Pantothenic acid (B5)', 'mg'),
  n('vitamin_b6_mg', 'Vitamin B6', 'mg'),
  n('biotin_ug', 'Biotin (B7)', 'ug'),
  n('folate_ug', 'Folate (B9)', 'ug'),
  n('vitamin_b12_ug', 'Vitamin B12', 'ug'),
  n('choline_mg', 'Choline', 'mg'),
  n('omega3_g', 'Omega-3 fatty acids', 'g'),
  n('omega6_g', 'Omega-6 fatty acids', 'g'),
  n('caffeine_mg', 'Caffeine', 'mg'),
] as const satisfies readonly NutrientDef[];

export type NutrientId = (typeof NUTRIENTS)[number]['id'];
export const NUTRIENT_IDS = NUTRIENTS.map((x) => x.id) as [NutrientId, ...NutrientId[]];

/**
 * How nutrients are shown to people, everywhere (ADR 0094): these groups, in this order, and in each the
 * order below. Macros first, then what is part of them, in the order of a food label; minerals and vitamins as the
 * Dietary Reference Intakes group them (choline with the vitamins). The type check fails for one in no group.
 */
export const NUTRIENT_GROUPS = [
  { id: 'macros', label: 'Macros', nutrients: ['energy_j', 'protein_g', 'carbohydrate_g', 'fat_g', 'fibre_g'] },
  {
    id: 'sugars_fats',
    label: 'Sugars and fats',
    nutrients: ['sugars_g', 'added_sugars_g', 'saturated_fat_g', 'trans_fat_g', 'monounsaturated_fat_g', 'polyunsaturated_fat_g', 'omega3_g', 'omega6_g', 'cholesterol_mg'],
  },
  {
    id: 'minerals',
    label: 'Minerals',
    nutrients: ['sodium_mg', 'potassium_mg', 'calcium_mg', 'magnesium_mg', 'phosphorus_mg', 'iron_mg', 'zinc_mg', 'copper_mg', 'manganese_mg', 'selenium_ug', 'iodine_ug'],
  },
  {
    id: 'vitamins',
    label: 'Vitamins',
    nutrients: [
      'vitamin_a_ug', 'vitamin_c_mg', 'vitamin_d_ug', 'vitamin_e_mg', 'vitamin_k_ug',
      'thiamin_mg', 'riboflavin_mg', 'niacin_mg', 'pantothenic_acid_mg', 'vitamin_b6_mg', 'biotin_ug', 'folate_ug', 'vitamin_b12_ug',
      'choline_mg',
    ],
  },
  { id: 'other', label: 'Other', nutrients: ['water_g', 'alcohol_g', 'caffeine_mg'] },
] as const satisfies readonly { id: string; label: string; nutrients: readonly NutrientId[] }[];

/**
 * On nearly every food label: what a food's form always shows (2.10). In each group they come first, so the rest of
 * the group opens under them.
 */
export const LABEL_NUTRIENTS = [
  'energy_j', 'protein_g', 'carbohydrate_g', 'fat_g', 'fibre_g', 'sugars_g', 'added_sugars_g', 'saturated_fat_g', 'sodium_mg',
] as const satisfies readonly NutrientId[];

type Ungrouped = Exclude<NutrientId, (typeof NUTRIENT_GROUPS)[number]['nutrients'][number]>;
const everyOneHasAGroup: [Ungrouped] extends [never] ? true : Ungrouped = true;
void everyOneHasAGroup;

const DEFS = new Map<string, NutrientDef & { id: NutrientId }>(NUTRIENTS.map((x) => [x.id, x]));

export interface NutrientGroup {
  id: (typeof NUTRIENT_GROUPS)[number]['id'];
  label: string;
  nutrients: (NutrientDef & { id: NutrientId })[];
}

/** The nutrients of `shown` (all of them, left out) in their groups; a group with none of them is left out. An id that is none is an error. */
export function groupNutrients(shown?: Iterable<string>): NutrientGroup[] {
  const only = shown && new Set(shown);
  for (const id of only ?? []) if (!DEFS.has(id)) throw new Error(`no such nutrient: ${id}`);
  return NUTRIENT_GROUPS.map((g) => ({ id: g.id, label: g.label, nutrients: g.nutrients.filter((id) => !only || only.has(id)).map((id) => DEFS.get(id)!) })).filter((g) => g.nutrients.length);
}

/** The nutrients of `shown` one after another, in the same order as in their groups. */
export const orderNutrients = (shown: Iterable<string>) => groupNutrients(shown).flatMap((g) => g.nutrients);
