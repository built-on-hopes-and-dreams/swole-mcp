/**
 * How diet figures read (X-9 units, X-6 hide numbers, principle 3 "missing is not zero"). Energy is
 * stored in joules and shown in the user's energy unit (kcal or kJ); food amounts in g or oz, drinks
 * in ml or fl oz, water in the fluid unit. Hide numbers hides energy and every figure that reveals
 * it (lifestyle 2.6); food names, portions and protein grams stay.
 */
import { NUTRIENTS, TARGETS, UNITS, formatSI, fromSI, orderNutrients, type GuardReason, type NutrientId, type ResolvedUnits, type UnitId } from '@swole/shared';

export interface DietUnits {
  energy: 'kcal' | 'kj';
  food: 'g' | 'oz';
  fluid: 'l' | 'ml' | 'fl_oz';
  /** Body weight, for a plan's weekly rate (X-9). */
  bodyMass: UnitId;
}

export const dietUnits = (u: ResolvedUnits): DietUnits => ({ energy: u.energy as DietUnits['energy'], food: u.food_mass as DietUnits['food'], fluid: u.fluid_volume as DietUnits['fluid'], bodyMass: u.body_mass });

/**
 * A plan's weekly rate in the user's body-weight unit ("−0.40 kg a week", "+0.5 lb a week"); with Hide
 * numbers only its direction stays (lifestyle 2.6: "the weight rate in kg (direction stays)").
 */
export function rateText(kgPerWeek: number, units: DietUnits, hide: boolean): string {
  if (kgPerWeek === 0) return 'holding weight';
  if (hide) return kgPerWeek < 0 ? 'losing weight' : 'gaining weight';
  return `${kgPerWeek > 0 ? '+' : '−'}${formatSI(units.bodyMass, Math.abs(kgPerWeek), true)} a week`;
}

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

/** Said once under many totals in place of "at least" on each, when a food among them lists no value for one (principle 3). */
export const PARTLY_LISTED = 'Some foods don’t list every nutrient';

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

/** A food's listed value for one nutrient, per its basis ("Listed: 120 kcal per 100 g"); energy hidden with Hide numbers (X-6). */
export function listedText(id: NutrientId, seen: number | null, food: { current: { basisAmount: number; basisUnit: string } }, units: DietUnits, hide: boolean): string {
  return `Listed: ${seen == null ? 'not listed' : nutrientAmount(id, seen, units, hide)} per ${food.current.basisAmount} ${food.current.basisUnit}`;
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
/** A cup's size: whole millilitres where the user counts in litres, since "0.25 L" is no size a glass has on it. */
export const cupText = (m3: number, units: DietUnits) => waterText(m3, units.fluid === 'l' && m3 < 0.001 ? { ...units, fluid: 'ml' } : units);

export const waterText = (m3: number, units: DietUnits) => `${round2(fromSI(units.fluid, m3)).toLocaleString('en')} ${UNITS[units.fluid].symbol}`;
const round2 = (x: number) => Math.round(x * 100) / 100;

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

/** The basis unit by its name, among a food's portions. */
export const basisName = (unit: 'g' | 'ml' | 'unit', units: DietUnits): string =>
  unit === 'g' ? (units.food === 'oz' ? 'Ounces' : 'Grams') : unit === 'ml' ? (units.fluid === 'fl_oz' ? 'Fluid ounces' : 'Millilitres') : 'Units';

/** The keypad unit for a basis unit in the user's units; null: a bare count (tablets, pieces). */
export const basisCellUnit = (unit: 'g' | 'ml' | 'unit', units: DietUnits): 'g' | 'oz' | 'ml' | 'fl_oz' | null =>
  unit === 'g' ? units.food : unit === 'ml' ? (units.fluid === 'fl_oz' ? 'fl_oz' : 'ml') : null;

/**
 * Why a plan waits for the user (X-6), in plain words: never failure language. The reasons are the
 * command's (get_nutrition_plan judges each plan against its lines and the confirmation in force); the
 * screen only words them.
 */
export function guardReasons(
  p: { targets: Record<string, { energyJ: number }>; rateKgPerWeek: number; guard: { energyFloorJ: number; lossLineKgPerWeek: number; reasons: readonly GuardReason[] } },
  units: DietUnits,
  hide: boolean,
): string[] {
  const share = `${TARGETS.lossLineShare * 100}%`;
  return p.guard.reasons.map((r) => {
    if (r === 'energy_floor') {
      const low = Math.min(p.targets.training!.energyJ, p.targets.rest!.energyJ);
      return hide ? 'Energy is under the floor for unsupervised diets' : `Energy goes to ${energyNumber(low, units.energy, false)} ${UNITS[units.energy].symbol}, under the floor of ${energyNumber(p.guard.energyFloorJ, units.energy, false)} for unsupervised diets`;
    }
    return hide
      ? `The loss rate is faster than ${share} of body weight a week`
      : `It loses ${formatSI(units.bodyMass, Math.abs(p.rateKgPerWeek), true)} a week, faster than ${share} of your body weight (${formatSI(units.bodyMass, p.guard.lossLineKgPerWeek)})`;
  });
}

export const pinnedText = (pinned: readonly string[]) => `Pinned: ${orderNutrients(pinned).map((n) => n.label).join(', ')}`;

/** What leads a day's targets, where there is room for two. */
export const targetsBrief = (d: { energyJ: number; proteinG: number }, units: DietUnits, hide: boolean) => [hide ? null : energyText(d.energyJ, units.energy, false), `Protein ${grams(d.proteinG)}`].filter(Boolean).join(' · ');

/** A day's targets in one line. */
export const targetsText = (d: { energyJ: number; proteinG: number; carbohydrateG: number; fatG: number; fibreG: number; waterM3?: number | null }, units: DietUnits, hide: boolean) =>
  [hide ? null : energyText(d.energyJ, units.energy, false), `protein ${grams(d.proteinG)}`, `carbohydrate ${grams(d.carbohydrateG)}`, `fat ${grams(d.fatG)}`, `fibre ${grams(d.fibreG)}`, d.waterM3 ? `water ${waterText(d.waterM3, units)}` : null].filter(Boolean).join(' · ');
