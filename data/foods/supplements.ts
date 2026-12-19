/**
 * The starter supplement list (lifestyle D-11, 2.5): generic supplements in their common strengths,
 * per serving as labels state them (a tablet or capsule is basis 1 unit), so a B12 tablet needs no
 * made-up mass. Strengths are label conventions, not nutrient data: each item names its convention.
 * Whey protein takes the values of an open-table row (per 100 g, with a scoop portion). A branded
 * product with other strengths is the user's own supplement (create_food or the label scanner).
 * Energy of a tablet is 0 unless its label carries macronutrients (fish oil: its fat, Atwater 9 kcal/g).
 */
export interface Supplement {
  slug: string;
  name: string;
  aliases: string[];
  /** Per serving (basis 1 unit), or the open-table row whose per-100 g values it takes. */
  values?: Record<string, number>;
  sameAs?: string;
  portions: { label: string; amount: number }[];
  note: string;
}

const KCAL = 4184;

export const SUPPLEMENTS: Supplement[] = [
  { slug: 'creatine-monohydrate', name: 'Creatine monohydrate', aliases: ['creatine', 'creatine powder'], values: { energy_j: 0 }, portions: [{ label: 'Scoop (5 g)', amount: 1 }], note: 'one 5 g serving, the common label serving; creatine carries no nutrient in the nutrient list' },
  { slug: 'whey-protein-concentrate', name: 'Whey protein concentrate', aliases: ['whey', 'whey protein', 'protein powder'], sameAs: 'usda-sr:173180', portions: [{ label: 'Scoop (30 g)', amount: 30 }], note: 'values of USDA SR Legacy 173180 (Beverages, Protein powder whey based); 30 g scoop as labels commonly state' },
  { slug: 'whey-protein-isolate', name: 'Whey protein isolate', aliases: ['whey isolate', 'isolate protein'], sameAs: 'cnf:7229', portions: [{ label: 'Scoop (30 g)', amount: 30 }], note: 'values of CNF 7229 (Beverage, whey protein isolate, powder); 30 g scoop as labels commonly state' },
  { slug: 'vitamin-b12-500', name: 'Vitamin B12 500 µg tablet', aliases: ['b12', 'b12 tablet', 'methylcobalamin 500'], values: { energy_j: 0, vitamin_b12_ug: 500 }, portions: [{ label: 'Tablet', amount: 1 }], note: '500 µg per tablet, a common label strength' },
  { slug: 'vitamin-b12-1500', name: 'Vitamin B12 1500 µg tablet', aliases: ['methylcobalamin 1500', 'b12 1500'], values: { energy_j: 0, vitamin_b12_ug: 1500 }, portions: [{ label: 'Tablet', amount: 1 }], note: '1500 µg per tablet, a common label strength in India' },
  { slug: 'vitamin-d3-1000', name: 'Vitamin D3 1000 IU', aliases: ['vitamin d', 'd3', 'cholecalciferol 1000'], values: { energy_j: 0, vitamin_d_ug: 25 }, portions: [{ label: 'Tablet or capsule', amount: 1 }], note: '1000 IU per tablet = 25 µg (1 µg = 40 IU)' },
  { slug: 'vitamin-d3-2000', name: 'Vitamin D3 2000 IU', aliases: ['d3 2000'], values: { energy_j: 0, vitamin_d_ug: 50 }, portions: [{ label: 'Tablet or capsule', amount: 1 }], note: '2000 IU per tablet = 50 µg' },
  { slug: 'vitamin-d3-60000', name: 'Vitamin D3 60000 IU sachet', aliases: ['d3 60k', 'vitamin d sachet', 'uprise d3', 'd3 60000'], values: { energy_j: 0, vitamin_d_ug: 1500 }, portions: [{ label: 'Sachet or capsule', amount: 1 }], note: '60,000 IU per sachet or capsule = 1500 µg, the weekly strength common in India' },
  { slug: 'fish-oil-1000', name: 'Fish oil 1000 mg capsule', aliases: ['fish oil', 'omega 3', 'omega-3 capsule'], values: { energy_j: 9 * KCAL, fat_g: 1, omega3_g: 0.3 }, portions: [{ label: 'Capsule', amount: 1 }], note: '1000 mg fish oil with 30 % omega-3 (EPA + DHA), the most common label; energy from its fat at 9 kcal/g' },
  { slug: 'iron-folic-acid', name: 'Iron and folic acid tablet (IFA)', aliases: ['iron tablet', 'ifa tablet', 'iron folic acid'], values: { energy_j: 0, iron_mg: 60, folate_ug: 850 }, portions: [{ label: 'Tablet', amount: 1 }], note: '60 mg elemental iron and 500 µg folic acid (Anemia Mukt Bharat adult tablet); folate as DFE = 500 × 1.7' },
  { slug: 'calcium-500', name: 'Calcium 500 mg tablet', aliases: ['calcium tablet', 'calcium carbonate'], values: { energy_j: 0, calcium_mg: 500 }, portions: [{ label: 'Tablet', amount: 1 }], note: '500 mg elemental calcium per tablet (1250 mg calcium carbonate), a common label strength' },
  { slug: 'caffeine-200', name: 'Caffeine 200 mg tablet', aliases: ['caffeine tablet', 'caffeine pill'], values: { energy_j: 0, caffeine_mg: 200 }, portions: [{ label: 'Tablet', amount: 1 }], note: '200 mg caffeine per tablet, the common label strength' },
  { slug: 'pre-workout-caffeine-200', name: 'Pre-workout (200 mg caffeine)', aliases: ['pre workout', 'preworkout', 'pre-workout'], values: { caffeine_mg: 200 }, portions: [{ label: 'Scoop', amount: 1 }], note: 'caffeine 200 mg per scoop, a common pre-workout label; other values vary by product (make your own from its label)' },
];
