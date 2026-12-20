/**
 * What cooking does to the raw ingredients of the Indian dish set (owner's O-1 (b): "yield and
 * retention factors"). scripts/foods/build.ts applies, to each raw ingredient a dish cooks:
 * - a nutrient retention factor (the share of a vitamin or mineral left after that cooking), from the
 *   USDA Table of Nutrient Retention Factors, Release 6 (2007), by the code whose method matches;
 * - a weight yield (cooked weight ÷ raw weight) where Bognár's tables give one for that food and
 *   method, so the dish's cooked weight is the sum of its parts after cooking.
 * Cooked staple rows (boiled pulses, cooked rice, breads, boiled vegetables, cooked meats) stay as
 * the tables measured them: their losses are already in their values. Energy and macronutrients
 * are never scaled by retention (recipeValues). Each value below was read from the published table
 * (sources at the end of each block) and cites its code; which code fits each ingredient's cooking
 * in a dish is our choice and is on the nutritionist review list (data/foods/README.md).
 */
import type { NutrientId } from '../../packages/shared/src/diet/nutrients.ts';
import type { IngredientKey } from './indian/ingredients.ts';

export const RETENTION_SOURCE =
  'USDA Table of Nutrient Retention Factors, Release 6 (2007), Nutrient Data Laboratory, ARS (ars.usda.gov/ARSUserFiles/80400535/Data/retn/retn06.pdf and retn06.txt), read 2026-12-20';

/** Retention, % of the raw value, by USDA nutrient number: 301 Ca, 303 Fe, 304 Mg, 305 P, 306 K, 307 Na, 309 Zn, 312 Cu, 401 vitamin C, 404 thiamin, 405 riboflavin, 406 niacin, 415 B6, 432 folate total, 421 choline, 418 B12, 392 vitamin A RE. */
const ROW = (pct: [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number]) => pct;
const RETENTION_PCT = {
  '0103': { description: 'EGGS,FRIED,SCRAMBLED', pct: ROW([100, 100, 100, 100, 100, 100, 100, 100, 80, 85, 95, 95, 95, 75, 85, 85, 100]) },
  '0301': { description: 'FLOUR/MEAL,BAKED', pct: ROW([100, 100, 100, 100, 100, 100, 100, 100, 80, 80, 90, 90, 90, 70, 95, 100, 90]) },
  '0358': { description: 'CEREAL,REG/QUICK,COOKED', pct: ROW([100, 95, 100, 95, 95, 100, 100, 95, 80, 80, 90, 90, 90, 70, 100, 100, 90]) },
  '0432': { description: 'RICE,WHITE/BROWN,COOKED,WATER USED', pct: ROW([100, 95, 100, 95, 95, 100, 100, 95, 80, 80, 90, 100, 95, 70, 100, 100, 95]) },
  '0502': { description: 'LEGUMES,CKD 15/20MIN,BLD,WATER USED', pct: ROW([90, 90, 85, 95, 80, 95, 90, 75, 70, 70, 80, 75, 75, 65, 100, 100, 90]) },
  '2151': { description: 'MILK,HEATED APPROX 10MIN', pct: ROW([100, 100, 100, 100, 100, 100, 100, 100, 85, 90, 100, 100, 90, 85, 90, 80, 100]) },
  '2152': { description: 'MILK,HEATED APPROX 30MIN', pct: ROW([100, 100, 100, 100, 100, 100, 100, 100, 65, 75, 100, 100, 75, 80, 75, 55, 100]) },
  '2153': { description: 'MILK,HEATED APPROX 1 HOUR', pct: ROW([100, 100, 100, 100, 100, 100, 100, 100, 45, 60, 100, 100, 55, 70, 60, 30, 100]) },
  '3006': { description: 'VEG,GREENS,BOILED,WATER USED', pct: ROW([100, 100, 100, 100, 100, 100, 100, 100, 70, 90, 95, 95, 95, 75, 100, 100, 95]) },
  '3456': { description: 'VEG,ROOTS,ETC,BOILED,WATER USED', pct: ROW([100, 100, 100, 100, 100, 100, 100, 100, 75, 90, 95, 95, 95, 80, 100, 100, 90]) },
  '3776': { description: 'VEG,OTHER,BLD,WATER USED', pct: ROW([100, 100, 100, 100, 100, 100, 100, 100, 85, 90, 95, 95, 90, 85, 100, 100, 95]) },
} as const;
export type RetentionCode = keyof typeof RETENTION_PCT;

/** Our nutrient keys in the order of the USDA numbers above. Nutrients the table has no factor for keep their raw value. */
const KEYS: NutrientId[] = ['calcium_mg', 'iron_mg', 'magnesium_mg', 'phosphorus_mg', 'potassium_mg', 'sodium_mg', 'zinc_mg', 'copper_mg', 'vitamin_c_mg', 'thiamin_mg', 'riboflavin_mg', 'niacin_mg', 'vitamin_b6_mg', 'folate_ug', 'choline_mg', 'vitamin_b12_ug', 'vitamin_a_ug'];

export const RETENTION: Record<RetentionCode, { description: string; factors: Partial<Record<NutrientId, number>> }> = Object.fromEntries(
  Object.entries(RETENTION_PCT).map(([code, r]) => [code, { description: r.description, factors: Object.fromEntries(KEYS.map((k, i) => [k, r.pct[i]! / 100])) }]),
) as never;

/**
 * The code for each raw ingredient as the dishes cook it: vegetables and aromatics simmered in the
 * dish with their liquid kept (the "water used" codes: roots and bulbs, other vegetables, greens),
 * eggs fried or scrambled, milk heated about 10 minutes (longer in the sweets below), raw rice and
 * flattened rice cooked in their liquid, flours baked or griddled, cereals cooked as porridge, raw
 * pulses in batters the nearest legume code. Fresh coriander and mint are added raw as garnish, so
 * they have none.
 */
export const COOKED_AS: Partial<Record<IngredientKey, RetentionCode>> = {
  onion: '3456',
  garlic: '3456',
  ginger: '3456',
  mooli: '3456',
  potato_raw: '3456',
  carrot_raw: '3456',
  tomato: '3776',
  capsicum: '3776',
  green_chilli: '3776',
  mushroom: '3776',
  jackfruit: '3776',
  cucumber: '3776',
  cauliflower_raw: '3776',
  cabbage_raw: '3776',
  peas_raw: '3776',
  beans_raw: '3776',
  eggplant_raw: '3776',
  spinach_raw: '3006',
  egg: '0103',
  milk: '2151',
  milk_toned: '2151',
  milk_buffalo: '2151',
  rice_raw: '0432',
  poha: '0432',
  idli_batter: '0432',
  atta: '0301',
  maida: '0301',
  besan: '0301',
  makki_flour: '0301',
  jowar_flour: '0301',
  kuttu_flour: '0301',
  singhara_flour: '0301',
  semolina: '0358',
  oats: '0358',
  sabudana: '0358',
  urad_raw: '0502',
};

/** Sweets whose milk simmers longer than the default 10 minutes: about 30 minutes, or about an hour when it is reduced. */
export const MILK_HEATED: Record<string, RetentionCode> = {
  kheer: '2152',
  'seviyan-kheer': '2152',
  phirni: '2152',
  'sabudana-kheer': '2152',
  'lauki-kheer': '2152',
  'gajar-halwa': '2152',
  'moong-dal-halwa': '2152',
  'rasmalai-home': '2152',
  rabri: '2153',
  'kulfi-home': '2153',
};

/** Dishes eaten without cooking the raw ingredients named (or all of them): salads, chaats, raitas, chutneys, cold drinks. */
export const UNCOOKED: Record<string, readonly IngredientKey[] | 'all'> = {
  'moong-sprouts-salad': 'all',
  'chana-chaat': 'all',
  'bhel-puri': 'all',
  'sev-puri': ['onion'],
  'aloo-tikki-chaat': ['onion'],
  'cucumber-raita': 'all',
  'onion-raita': 'all',
  'green-chutney': 'all',
  'coconut-chutney': 'all',
  'peanut-chutney': 'all',
  kachumber: 'all',
  'sweet-lassi': 'all',
  'banana-shake': 'all',
  'mango-shake': 'all',
  'cold-coffee': 'all',
  thandai: 'all',
  'rose-milk': 'all',
};

export const YIELD_SOURCE =
  'Bognár A. (2002), Tables on weight yield of food and retention factors of food constituents for the calculation of nutrient composition of cooked foods (dishes), BFE-R-02-03, Bundesforschungsanstalt für Ernährung, Karlsruhe (publikationen.bibliothek.kit.edu/9642002/1928), read 2026-12-20';

/** Cooked weight ÷ raw weight for a raw ingredient a dish cooks, where Bognár gives one for that food and method. */
export const YIELDS: Partial<Record<IngredientKey, { factor: number; method: string }>> = {
  cauliflower_raw: { factor: 0.92, method: 'cauliflower, stewed' },
  cabbage_raw: { factor: 0.93, method: 'cabbage (white), stewed' },
  peas_raw: { factor: 0.92, method: 'green peas, stewed' },
  potato_raw: { factor: 1.05, method: 'potatoes without peel, stewed' },
  spinach_raw: { factor: 0.84, method: 'spinach, stewed' },
  carrot_raw: { factor: 0.96, method: 'carrots, stewed' },
  beans_raw: { factor: 0.93, method: 'green beans, stewed' },
  eggplant_raw: { factor: 0.8, method: 'egg-plants, stewed' },
  onion: { factor: 0.83, method: 'onions, fried in pan until transparent' },
};
