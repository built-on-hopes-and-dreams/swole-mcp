/**
 * How diet figures read (X-9 units, X-6 hide numbers, principle 3 "missing is not zero"). Energy is
 * stored in joules and shown in the user's energy unit (kcal or kJ); food amounts in g or oz, drinks
 * in ml or fl oz, water in the fluid unit. Hide numbers hides energy and every figure that reveals
 * it (lifestyle 2.6); food names, portions and protein grams stay.
 */
import { NUTRIENTS, UNITS, fromSI, type NutrientId, type ResolvedUnits } from '@swole/shared';

export interface DietUnits {
  energy: 'kcal' | 'kj';
  food: 'g' | 'oz';
  fluid: 'l' | 'ml' | 'fl_oz';
}

export const dietUnits = (u: ResolvedUnits): DietUnits => ({ energy: u.energy as DietUnits['energy'], food: u.food_mass as DietUnits['food'], fluid: u.fluid_volume as DietUnits['fluid'] });

/** Shown in place of a hidden figure. */
export const HIDDEN = '•••';

/** Energy as a bare number in the user's unit ("1,840"), or the hidden mark. */
export function energyNumber(j: number, unit: DietUnits['energy'], hide: boolean): string {
  if (hide) return HIDDEN;
  return Math.round(fromSI(unit, j)).toLocaleString('en');
}

/** "1,840 kcal". */
export const energyText = (j: number, unit: DietUnits['energy'], hide: boolean) => (hide ? HIDDEN : `${energyNumber(j, unit, false)} ${UNITS[unit].symbol}`);

/** A day's total with its coverage: "at least 1,840" when some entries had no value (principle 3). */
export const atLeast = (text: string, missing: number) => (missing > 0 ? `at least ${text}` : text);

/** Grams of a macro, whole above 10 g, one decimal below. */
export const grams = (g: number) => `${g >= 10 ? Math.round(g) : Math.round(g * 10) / 10} g`;

/** A nutrient's amount in its keyed unit ("12 mg", "2.4 µg"); energy through `energyText`. */
export function nutrientAmount(id: NutrientId, v: number, units: DietUnits, hide: boolean): string {
  const n = NUTRIENTS.find((x) => x.id === id)!;
  if (n.unit === 'J') return energyText(v, units.energy, hide);
  const sym = n.unit === 'ug' ? 'µg' : n.unit;
  const shown = v >= 100 ? Math.round(v) : v >= 10 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100;
  return `${shown.toLocaleString('en')} ${sym}`;
}

/** An amount of a food's basis unit in the user's units: "150 g", "5.3 oz", "250 ml", "2 units". */
export function basisAmountText(amount: number, unit: 'g' | 'ml' | 'unit', units: DietUnits): string {
  if (unit === 'unit') return `${round1(amount)} ${amount === 1 ? 'unit' : 'units'}`;
  if (unit === 'g') return units.food === 'oz' ? `${round1(fromSI('oz', amount))} oz` : `${Math.round(amount)} g`;
  const ml = amount / 1e6;
  return units.fluid === 'fl_oz' ? `${round1(fromSI('fl_oz', ml))} fl oz` : `${Math.round(amount)} ml`;
}

/** An entry's portion: "2 × Roti (40 g)" or "150 g". */
export function portionText(e: { quantity: number; portion: { label: string; basisAmount: number } | null }, basisUnit: 'g' | 'ml' | 'unit' | null, units: DietUnits): string {
  if (e.portion) return `${round1(e.quantity)} × ${e.portion.label}`;
  return basisUnit ? basisAmountText(e.quantity, basisUnit, units) : `${round1(e.quantity)}`;
}

/** Water in the fluid unit: "1.5 L", "750 ml". */
export const waterText = (m3: number, units: DietUnits) => `${round1(fromSI(units.fluid, m3)).toLocaleString('en')} ${UNITS[units.fluid].symbol}`;

const round1 = (x: number) => Math.round(x * 10) / 10;

/** A source's short badge on a result row (X-10: every food shows its source); its attribution is in the food's sheet. */
export const SOURCE_BADGE: Record<string, string> = {
  usda_fdc: 'USDA',
  usda_sr: 'USDA',
  cnf: 'CNF',
  cofid: 'CoFID',
  bls: 'BLS',
  fsvo: 'Swiss',
  indian_set: 'Indian',
  supplements: 'Supplement',
  own: 'Yours',
  label: 'Label',
  off: 'Open Food Facts',
  copy: 'Your copy',
};

/** A basis amount as the keypad cell's SI value (food mass is SI in grams, volumes in m³), and back. A count is itself. */
export const basisToSI = (amount: number, unit: 'g' | 'ml' | 'unit'): number => (unit === 'ml' ? amount / 1e6 : amount);
export const siToBasis = (si: number, unit: 'g' | 'ml' | 'unit'): number => (unit === 'ml' ? si * 1e6 : si);

/** The keypad unit for a basis unit in the user's units; null: a bare count (tablets, pieces). */
export const basisCellUnit = (unit: 'g' | 'ml' | 'unit', units: DietUnits): 'g' | 'oz' | 'ml' | 'fl_oz' | null =>
  unit === 'g' ? units.food : unit === 'ml' ? (units.fluid === 'fl_oz' ? 'fl_oz' : 'ml') : null;
