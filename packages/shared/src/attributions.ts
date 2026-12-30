/**
 * Every dataset the app shows values from, with its licence (lifestyle X-10, D-8): the food tables,
 * Open Food Facts, what the Indian set is cooked with, the nutrient reference sets with each document
 * their values were read from, the exercise catalogue, and the 3D body. One list for the app's Attributions page;
 * food rows carry their own source (FOOD_SOURCES) and agents get Open Food Facts' attribution with its
 * data. Built from the rows themselves (FOOD_SOURCES, NUTRIENT_REFERENCES), so a new source or
 * reference document shows here with no extra step.
 */
import { NUTRIENT_REFERENCES, REFERENCE_SETS, type ReferenceSet } from './db/references.gen.ts';
import { FOOD_SOURCES } from './diet/vocab.ts';

export interface Attribution {
  id: string;
  /** What it is and who made it, as they ask to be credited. */
  title: string;
  licence: string;
}

/** The food data: the catalogue's tables and sets, and Open Food Facts for scanned products. */
export const FOOD_ATTRIBUTIONS: readonly Attribution[] = FOOD_SOURCES.filter((s) => s.kind === 'catalogue' || s.id === 'off').map((s) => ({ id: s.id, title: s.attribution, licence: s.licence }));

/** What the Indian dishes are computed with (data/foods: cooking.ts, measures.ts). */
export const COOKING_ATTRIBUTIONS: readonly Attribution[] = [
  { id: 'usda_retention', title: 'USDA Table of Nutrient Retention Factors, Release 6 (2007), Nutrient Data Laboratory, ARS', licence: 'Public domain' },
  { id: 'bognar', title: 'Bognár A. (2002), Tables on weight yield of food and retention factors of food constituents for the calculation of nutrient composition of cooked foods (dishes), Bundesforschungsanstalt für Ernährung', licence: 'Cited' },
  { id: 'fsanz_density', title: 'FSANZ Nutrition Panel Calculator, specific gravities (densities for household measures)', licence: 'Cited' },
];

export const REFERENCE_SET_LABEL: Record<ReferenceSet, string> = { icmr_nin_2020: 'ICMR-NIN 2020 (India)', us_dri: 'US Dietary Reference Intakes', eu_drv: 'EU Dietary Reference Values (EFSA)' };

/** Each nutrient reference set with the documents its values were read from and how many values it holds ("not entered" when none). */
export function referenceAttributions(): { set: ReferenceSet; label: string; values: number; sources: string[] }[] {
  return REFERENCE_SETS.map((set) => {
    const rows = NUTRIENT_REFERENCES.filter((r) => r.set === set);
    return { set, label: REFERENCE_SET_LABEL[set], values: rows.length, sources: [...new Set(rows.map((r) => r.source))].sort() };
  });
}

/** The exercise catalogue (data/exercises). */
export const EXERCISE_ATTRIBUTIONS: readonly Attribution[] = [{ id: 'free_exercise_db', title: 'free-exercise-db by yuhonas: base exercises, instructions and images', licence: 'Unlicense (public domain)' }];

/** The 3D body (assets/body). CC BY-SA asks for the makers' names, the licence, and word that it was changed. */
export const BODY_ATTRIBUTIONS: readonly Attribution[] = [
  { id: 'z_anatomy', title: 'Z-Anatomy, the libre 3D atlas of anatomy (z-anatomy.com): the muscles, reduced to those you train and simplified for the phone, and the measurement pictures made from them', licence: 'CC BY-SA 4.0, and so is this version of them' },
  { id: 'bodyparts3d', title: 'BodyParts3D, The Database Center for Life Science: the scans Z-Anatomy is made from', licence: 'CC BY-SA 2.1 Japan' },
];

/** Icons from a set (the scale and the arrows beside Weight and Height). */
export const ICON_ATTRIBUTIONS: readonly Attribution[] = [{ id: 'material_symbols', title: 'Material Symbols, Google: the weight and height icons', licence: 'Apache License 2.0' }];
