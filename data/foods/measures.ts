/**
 * Our measures table (lifestyle 2.5 item 3): the size of each household measure, with where the size
 * comes from, and the rules that attach measures by category to the open-table rows that carry none
 * (only USDA rows have household measures). scripts/foods/build.ts reads it.
 *
 * Volumes are millilitres; a portion stores grams (the food's basis is 100 g), so a volume measure
 * attached to a food needs the food's density, which each rule states. Dishes in the Indian set carry
 * their own portion weights (data/foods/indian/dishes.ts), so the katori volume here is only for rows
 * of the open tables. Sizes marked `review` are our convention and are on the nutritionist review
 * list (data/foods/README.md, "Nutritionist review list").
 */
import type { HOUSEHOLD_MEASURES } from '../../packages/shared/src/diet/vocab.ts';

export type MeasureId = (typeof HOUSEHOLD_MEASURES)[number]['id'];

export interface MeasureSize {
  /** Millilitres (volume measures) or grams (scoop). */
  ml?: number;
  g?: number;
  source: string;
  review?: true;
}

export const MEASURE_SIZES: Partial<Record<MeasureId, MeasureSize>> = {
  tablespoon: { ml: 15, source: 'US FDA 21 CFR 101.9(b)(5)(viii): 1 tablespoon = 15 mL' },
  teaspoon: { ml: 5, source: 'US FDA 21 CFR 101.9(b)(5)(viii): 1 teaspoon = 5 mL' },
  cup: { ml: 240, source: 'US FDA 21 CFR 101.9(b)(5)(viii): 1 cup = 240 mL' },
  glass: { ml: 250, source: 'our convention: a standard tumbler of 250 mL', review: true },
  katori: { ml: 150, source: 'our convention: a medium steel katori holds about 150 mL', review: true },
  bowl: { ml: 250, source: 'our convention: a serving bowl of 250 mL', review: true },
  ladle: { ml: 60, source: 'our convention: a serving ladle of 60 mL', review: true },
  peg_30: { ml: 30, source: 'the 30 mL small peg of Indian bar measures' },
  peg_60: { ml: 60, source: 'the 60 mL large peg of Indian bar measures' },
  bottle_330: { ml: 330, source: 'the 330 mL bottle or can as sold' },
  bottle_650: { ml: 650, source: 'the 650 mL beer bottle as sold in India' },
  scoop: { g: 30, source: 'the 30 g scoop most protein powder labels state', review: true },
};

/**
 * Densities (g per mL) are specific gravities from FSANZ's Nutrition Panel Calculator table
 * "Specific gravities" (Food Standards Australia New Zealand,
 * foodstandards.gov.au/business/labelling/nutrition-panel-calculator/specific-gravities, read
 * 2026-12-20; FSANZ calls them indicative). A food that table does not list carries our assumption,
 * marked `densityReview` and on the review list (data/foods/README.md).
 */
const FSANZ = 'FSANZ Nutrition Panel Calculator, Specific gravities';

/** A rule: rows whose name matches (and category, where the row has one) get these measures, at this density (g per mL). */
export interface MeasureRule {
  name: string;
  /** Where the row has a category, it must match too. */
  category?: RegExp;
  food: RegExp;
  /** Rows that match `food` but are not this kind of food (powders, dry mixes). */
  not?: RegExp;
  measures: MeasureId[];
  density: number;
  densitySource: string;
  /** Our assumption, not a published value: on the review list. */
  densityReview?: true;
}

/** First matching rule wins; rows that match none are logged in grams (and any USDA measures they have). */
export const MEASURE_RULES: MeasureRule[] = [
  { name: 'spirits', food: /\b(whisk(e)?y|vodka|rum|gin|brandy|tequila)\b/i, not: /cake|sauce|flavou?r/i, measures: ['peg_30', 'peg_60'], density: 0.95, densitySource: `${FSANZ}: whisky 0.95 (vodka 0.96)` },
  { name: 'beer', food: /\bbeer\b/i, not: /bread|batter|cheese/i, measures: ['bottle_330', 'bottle_650', 'glass'], density: 1.01, densitySource: `${FSANZ}: beer 1.01` },
  { name: 'oils', category: /fats and oils/i, food: /\boil\b/i, not: /spray|dressing/i, measures: ['tablespoon', 'teaspoon'], density: 0.92, densitySource: `${FSANZ}: oil, various (not olive or peanut) 0.92; olive 0.91` },
  { name: 'ghee', category: /fats and oils/i, food: /\bghee\b/i, measures: ['tablespoon', 'teaspoon'], density: 0.92, densitySource: 'taken as the vegetable oils’ 0.92 (FSANZ lists no ghee)', densityReview: true },
  { name: 'milk and milk drinks', category: /beverage|drink|juice/i, food: /\b(milk|lassi|buttermilk|chaas)\b/i, not: /powder|dry|dried|instant|condensed|evaporated|chocolate|bread|cake|biscuit|pudding|cereal|substitute/i, measures: ['glass', 'cup'], density: 1.03, densitySource: `${FSANZ}: milk, cow, fluid, regular fat 1.03` },
  { name: 'juices and smoothies', category: /beverage|drink|juice/i, food: /\b(juice|smoothie|nectar)\b/i, not: /powder|dry|concentrate|lemon juice|lime juice/i, measures: ['glass', 'cup'], density: 1.05, densitySource: `${FSANZ}: juice, fruit or vegetable, various 1.05` },
  { name: 'soft drinks', category: /beverage|drink/i, food: /\b(soda|cola|lemonade|soft drink|carbonated)\b/i, not: /powder|dry|baking|bread|cake/i, measures: ['glass', 'cup'], density: 1.04, densitySource: `${FSANZ}: soft drink, various, sugar sweetened 1.04` },
  { name: 'tea, coffee and other drinks', category: /beverage|drink/i, food: /\b(tea|coffee|drink)\b/i, not: /powder|dry|dried|instant|granules|concentrate|leaves|beans|ground|chocolate|bread|cake|biscuit|pudding|cereal|substitute/i, measures: ['glass', 'cup'], density: 1.0, densitySource: 'taken as water’s 1.00 (FSANZ lists no brewed tea or coffee)', densityReview: true },
  { name: 'soups, curries and stews', category: /soup|mixed dish|meals, entrees|prepared dishes|curry/i, food: /\b(soup|curry|stew|dal|dhal|chili|chilli con)\b/i, not: /powder|dry|dehydrated|mix, dry|condensed/i, measures: ['katori', 'bowl'], density: 1.0, densitySource: 'taken as 1.00 (FSANZ lists only condensed canned soups, 1.09)', densityReview: true },
  { name: 'yoghurt and curd', food: /\b(yogh?urt|curd|dahi)\b/i, not: /powder|coated|covered|bar\b/i, measures: ['katori'], density: 1.04, densitySource: `${FSANZ}: yoghurt, various 1.04` },
  { name: 'honey', category: /soups, sauces|sweets/i, food: /\bhoney\b/i, not: /powder|dry|roasted|cake|biscuit|cereal|bread/i, measures: ['tablespoon', 'teaspoon'], density: 1.43, densitySource: `${FSANZ}: honey 1.43` },
  { name: 'sauces', category: /soups, sauces|sweets/i, food: /\b(sauce|ketchup)\b/i, not: /powder|dry|mix\b/i, measures: ['tablespoon', 'teaspoon'], density: 1.04, densitySource: `${FSANZ}: sauce, tomato 1.04 (soy 1.05)` },
  { name: 'jams, syrups, chutneys and spreads', category: /soups, sauces|sweets/i, food: /\b(jam|syrup|chutney|pickle|mayonnaise)\b/i, not: /powder|dry|mix\b/i, measures: ['tablespoon', 'teaspoon'], density: 1.1, densitySource: 'taken as 1.1 (FSANZ lists none of these)', densityReview: true },
];
