/**
 * Diet vocabularies (lifestyle 1.5, 2.5). Each list is a lookup table in Postgres
 * (`npm run db:lookups` writes the seed). Ids are stored in rows: never rename one; a value that
 * leaves is retired by the seed, not deleted.
 */

/** Household measures a food's portions can name ("1 katori", "half plate"). `basis`: the unit the measure is usually given in. */
export const HOUSEHOLD_MEASURES = [
  { id: 'katori', label: 'Katori', basis: 'ml' },
  { id: 'bowl', label: 'Bowl', basis: 'ml' },
  { id: 'cup', label: 'Cup', basis: 'ml' },
  { id: 'glass', label: 'Glass', basis: 'ml' },
  { id: 'ladle', label: 'Ladle', basis: 'ml' },
  { id: 'tablespoon', label: 'Tablespoon', basis: 'ml' },
  { id: 'teaspoon', label: 'Teaspoon', basis: 'ml' },
  { id: 'peg_30', label: 'Peg (30 ml)', basis: 'ml' },
  { id: 'peg_60', label: 'Large peg (60 ml)', basis: 'ml' },
  { id: 'bottle_330', label: 'Bottle (330 ml)', basis: 'ml' },
  { id: 'bottle_650', label: 'Bottle (650 ml)', basis: 'ml' },
  { id: 'roti', label: 'Roti', basis: 'unit' },
  { id: 'chapati', label: 'Chapati', basis: 'unit' },
  { id: 'paratha', label: 'Paratha', basis: 'unit' },
  { id: 'piece', label: 'Piece', basis: 'unit' },
  { id: 'plate', label: 'Full plate', basis: 'unit' },
  { id: 'half_plate', label: 'Half plate', basis: 'unit' },
  { id: 'scoop', label: 'Scoop', basis: 'g' },
] as const satisfies readonly { id: string; label: string; basis: 'g' | 'ml' | 'unit' }[];

/** What a household measure holds, in millilitres; where each comes from is in data/foods/measures.ts, which a test holds them to. */
export const MEASURE_ML = { tablespoon: 15, teaspoon: 5, spoon: 15, cup: 240, glass: 250, katori: 150, bowl: 250, ladle: 60, peg_30: 30, peg_60: 60, bottle_330: 330, bottle_650: 650, can: 330 } as const;

/** Where a food's values come from (X-10): catalogue datasets and the origins of a user's own food. */
export const FOOD_SOURCES = [
  { id: 'usda_fdc', kind: 'catalogue', licence: 'CC0 1.0', attribution: 'USDA FoodData Central, Foundation Foods' },
  { id: 'usda_sr', kind: 'catalogue', licence: 'CC0 1.0', attribution: 'USDA FoodData Central, SR Legacy' },
  { id: 'cnf', kind: 'catalogue', licence: 'Open Government Licence – Canada', attribution: 'Health Canada, Canadian Nutrient File 2026' },
  { id: 'cofid', kind: 'catalogue', licence: 'Open Government Licence v3.0', attribution: 'Public Health England, McCance and Widdowson’s CoFID 2021' },
  { id: 'bls', kind: 'catalogue', licence: 'CC BY 4.0', attribution: 'Max Rubner-Institut, Bundeslebensmittelschlüssel 4.0' },
  { id: 'fsvo', kind: 'catalogue', licence: 'FSVO terms of use (attribution)', attribution: 'Swiss Food Composition Database 7.1, FSVO' },
  { id: 'indian_set', kind: 'catalogue', licence: 'Swole recipes; ingredient values CC0 1.0, OGL–Canada, OGL v3.0, CC BY 4.0', attribution: 'Swole Indian dish set: recipes computed from USDA FoodData Central, Canadian Nutrient File, CoFID and BLS values' },
  { id: 'supplements', kind: 'catalogue', licence: 'Swole', attribution: 'Swole supplement list (label conventions)' },
  { id: 'own', kind: 'own', licence: 'Your own data', attribution: 'Made by you' },
  { id: 'label', kind: 'own', licence: 'Your own data', attribution: 'Read from a nutrition label' },
  { id: 'off', kind: 'own', licence: 'ODbL 1.0', attribution: 'Open Food Facts contributors' },
  { id: 'copy', kind: 'own', licence: 'Your own data', attribution: 'Your copy of a catalogue food' },
] as const satisfies readonly { id: string; kind: 'catalogue' | 'own'; licence: string; attribution: string }[];

/** How an entry was logged (success measures 1.9 read it). */
export const ENTRY_ORIGINS = ['search', 'barcode', 'label', 'words', 'recent', 'copy', 'stack', 'saved_meal', 'quick', 'agent'] as const;
export type EntryOrigin = (typeof ENTRY_ORIGINS)[number];

/** The diet type a user picks; it proposes the pinned nutrients (D-8). */
export const DIET_TYPES = ['vegetarian', 'eggetarian', 'vegan', 'non_vegetarian'] as const;
export type DietType = (typeof DIET_TYPES)[number];
