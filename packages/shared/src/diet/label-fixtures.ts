/**
 * Label parser fixtures: OCR-style text in the layouts Indian packs print (FSS Labelling and Display
 * Regulations 2020: per 100 g/ml and per serve columns, %RDA, energy in kcal, sometimes kJ). The
 * layouts are written by us to cover each case the parser must handle (column order, kJ/kcal pairs,
 * per-serve only, salt instead of sodium, OCR slips such as O for 0 and decimal commas); the numbers
 * are test inputs with their expected reading, not nutrition data about any product. D-4's accuracy
 * criterion (100 real labels, 90 % of energy/protein/fat/carbohydrate right) needs photos of real
 * packs run through the recogniser on a phone: see docs/features/diet.md.
 */
export interface LabelFixture {
  name: string;
  text: string;
  /** Expected per-basis values (energy in kcal for readability). */
  expect: { basis: { amount: number; unit: 'g' | 'ml' | 'unit' }; kcal?: number; protein_g?: number; fat_g?: number; carbohydrate_g?: number; sugars_g?: number; added_sugars_g?: number; saturated_fat_g?: number; trans_fat_g?: number; sodium_mg?: number; fibre_g?: number; cholesterol_mg?: number };
}

export const LABEL_FIXTURES: LabelFixture[] = [
  {
    name: 'biscuit, per 100 g then per serve with %RDA',
    text: `NUTRITIONAL INFORMATION (Approx. Values)
Per 100 g   Per serve (25 g)   %RDA per serve*
Energy (kcal) 482 120 6.0%
Protein (g) 7.1 1.8
Carbohydrate (g) 70.2 17.6
of which Total Sugars (g) 24.0 6.0
Added Sugars (g) 22.5 5.6 11.3%
Total Fat (g) 19.0 4.8 7.1%
Saturated Fat (g) 9.2 2.3 10.5%
Trans Fat (g) 0.1 0.03
Cholesterol (mg) 0 0
Sodium (mg) 310 78 3.9%`,
    expect: { basis: { amount: 100, unit: 'g' }, kcal: 482, protein_g: 7.1, carbohydrate_g: 70.2, sugars_g: 24, added_sugars_g: 22.5, fat_g: 19, saturated_fat_g: 9.2, trans_fat_g: 0.1, cholesterol_mg: 0, sodium_mg: 310 },
  },
  {
    name: 'namkeen, per serve column first',
    text: `Nutrition Information
Per serving (30g)  Per 100g
Energy 162 kcal 540 kcal
Protein 4.2 g 14.0 g
Carbohydrates 14.4 g 48.0 g
Total Fat 9.6 g 32.0 g
Sodium 222 mg 740 mg`,
    expect: { basis: { amount: 100, unit: 'g' }, kcal: 540, protein_g: 14, carbohydrate_g: 48, fat_g: 32, sodium_mg: 740 },
  },
  {
    name: 'milk, per 100 ml, kJ and kcal pair',
    text: `NUTRITION INFORMATION PER 100 ml
Energy 272 kJ / 65 kcal
Protein 3.2 g
Carbohydrate 4.8 g
Total Sugars 4.8 g
Fat 3.6 g
Saturated fat 2.3 g
Calcium 120 mg`,
    expect: { basis: { amount: 100, unit: 'ml' }, kcal: 65, protein_g: 3.2, carbohydrate_g: 4.8, sugars_g: 4.8, fat_g: 3.6, saturated_fat_g: 2.3 },
  },
  {
    name: 'whey, per serve only with serve size',
    text: `Nutritional Facts
Serving Size: 33 g (1 scoop)
Per Serving
Energy (kcal) 132
Protein (g) 24.0
Carbohydrate (g) 3.3
Total Sugars (g) 1.6
Fat (g) 2.2
Sodium (mg) 99`,
    expect: { basis: { amount: 100, unit: 'g' }, kcal: 400, protein_g: (24 * 100) / 33, carbohydrate_g: 10, fat_g: (2.2 * 100) / 33, sodium_mg: 300 },
  },
  {
    name: 'per serve only, no serve size: per unit',
    text: `Per serve
Energy 90 kcal
Protein 2 g
Total fat 3 g
Carbohydrate 14 g`,
    expect: { basis: { amount: 1, unit: 'unit' }, kcal: 90, protein_g: 2, fat_g: 3, carbohydrate_g: 14 },
  },
  {
    name: 'OCR slips: O for 0 and decimal commas',
    text: `Per 100g
Energy (kcal) 37O
Protein (g) 12,5
Carbohydrate (g) 6O,3
Fat (g) 8,O
Dietary Fibre (g) 9,8`,
    expect: { basis: { amount: 100, unit: 'g' }, kcal: 370, protein_g: 12.5, carbohydrate_g: 60.3, fat_g: 8, fibre_g: 9.8 },
  },
  {
    name: 'salt instead of sodium (EU-style import)',
    text: `Typical values per 100g
Energy 1850kJ 442kcal
Fat 21g
of which saturates 12g
Carbohydrate 55g
of which sugars 30g
Protein 6.0g
Salt 0.5g`,
    expect: { basis: { amount: 100, unit: 'g' }, kcal: 442, fat_g: 21, saturated_fat_g: 12, carbohydrate_g: 55, sugars_g: 30, protein_g: 6, sodium_mg: 200 },
  },
  {
    name: 'paneer, energy only in kJ',
    text: `Nutritional information per 100 g
Energy (kJ) 1110
Protein (g) 18.3
Fat (g) 20.8
Carbohydrate (g) 1.2`,
    expect: { basis: { amount: 100, unit: 'g' }, kcal: 1110000 / 4184, protein_g: 18.3, fat_g: 20.8, carbohydrate_g: 1.2 },
  },
  {
    name: 'ghee: zero carbs, mg cholesterol',
    text: `NUTRITIONAL INFORMATION Per 100g (approx)
Energy 897 kcal
Protein 0 g
Carbohydrate 0 g
Fat 99.7 g
Saturated Fatty Acids 62.0 g
Trans Fat 2.0 g
Cholesterol 250 mg`,
    expect: { basis: { amount: 100, unit: 'g' }, kcal: 897, protein_g: 0, carbohydrate_g: 0, fat_g: 99.7, saturated_fat_g: 62, trans_fat_g: 2, cholesterol_mg: 250 },
  },
  {
    name: 'juice, per 100 ml then per serve (200 ml)',
    text: `Nutrition Information Per 100 ml Per serve (200 ml)
Energy (kcal) 52 104
Carbohydrates (g) 12.9 25.8
Total Sugars (g) 12.4 24.8
Added Sugars (g) 6.0 12.0
Protein (g) 0.2 0.4
Fat (g) 0 0`,
    expect: { basis: { amount: 100, unit: 'ml' }, kcal: 52, carbohydrate_g: 12.9, sugars_g: 12.4, added_sugars_g: 6, protein_g: 0.2, fat_g: 0 },
  },
];
