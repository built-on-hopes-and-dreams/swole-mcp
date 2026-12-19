/**
 * Nutrients (lifestyle 2.2, 2.5; build spec §2 section 10). One entry per nutrient column of
 * `app.food_revisions` and `app.food_entry_quick_values`: the unit is part of the key, values are per
 * the food's basis amount, and null means "not measured". Energy is in joules (ADR 0007); nutrient
 * masses keep their dictionary unit so a value reads the same to people and agents (ADR 0047).
 * Order = column order and display order. Never rename a key; add one at the end.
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
