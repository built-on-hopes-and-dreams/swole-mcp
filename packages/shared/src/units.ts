/**
 * Units of measure (ADR 0007).
 *
 * Every number the app stores is in SI (or an SI-derived base) — metres, kilograms, seconds,
 * kelvin, joules. Units only exist at the edges: input converts display → SI once, display converts
 * SI → the user's unit. Never re-save a value that was round-tripped through a display unit.
 *
 * A *quantity* is semantic, not just physical: distance and body length are both lengths but are
 * shown in different units (km vs cm), and lifted load is a mass shown with different rounding than
 * body mass. Add a quantity here and every screen (unit preferences, inputs, charts) picks it up.
 */
import { z } from 'zod';

export interface UnitPart {
  /** Short symbol shown after the number, e.g. "ft". */
  symbol: string;
  /** SI amount per 1 of this part. */
  factor: number;
  /** Max decimals the user can type / we display. */
  decimals: number;
  /** Exclusive upper bound for non-leading parts (e.g. 12 for inches in ft+in). */
  max?: number;
}

export interface Unit {
  id: string;
  label: string;
  /** Linear units: SI = value * factor + offset. Compound units use `parts` instead. */
  factor: number;
  offset?: number;
  symbol: string;
  decimals: number;
  /** Decimals a typed value keeps when it has just these (`typed`): 1.25 kg, the smallest plates, reads as typed; 135 lb in kilograms is still 61.2. */
  exact?: number;
  /** Compound display, largest part first (ft+in, st+lb, h:mm:ss). */
  parts?: readonly UnitPart[];
}

const linear = (id: string, label: string, symbol: string, factor: number, decimals: number, offset = 0): Unit => ({
  id, label, symbol, factor, decimals, offset,
});

const compound = (id: string, label: string, parts: readonly UnitPart[]): Unit => {
  const last = parts[parts.length - 1]!;
  return { id, label, symbol: parts.map((p) => p.symbol).join(' '), factor: last.factor, decimals: last.decimals, parts };
};

/** All units, by id. Ids are stored in user preferences — never rename one, add a new id instead. */
export const UNITS = {
  // length
  m: linear('m', 'Metres', 'm', 1, 1),
  km: linear('km', 'Kilometres', 'km', 1000, 2),
  mi: linear('mi', 'Miles', 'mi', 1609.344, 2),
  cm: linear('cm', 'Centimetres', 'cm', 0.01, 1),
  in: linear('in', 'Inches', 'in', 0.0254, 1),
  ft_in: compound('ft_in', 'Feet + inches', [
    { symbol: 'ft', factor: 0.3048, decimals: 0 },
    { symbol: 'in', factor: 0.0254, decimals: 1, max: 12 },
  ]),
  // mass
  kg: { ...linear('kg', 'Kilograms', 'kg', 1, 1), exact: 2 },
  lb: { ...linear('lb', 'Pounds', 'lb', 0.45359237, 1), exact: 2 },
  st_lb: compound('st_lb', 'Stone + pounds', [
    { symbol: 'st', factor: 6.35029318, decimals: 0 },
    { symbol: 'lb', factor: 0.45359237, decimals: 1, max: 14 },
  ]),
  // time
  clock: compound('clock', 'Hours : minutes : seconds', [
    { symbol: 'h', factor: 3600, decimals: 0 },
    { symbol: 'min', factor: 60, decimals: 0, max: 60 },
    { symbol: 's', factor: 1, decimals: 0, max: 60 },
  ]),
  // temperature (affine)
  c: linear('c', 'Celsius', '°C', 1, 1, 273.15),
  f: linear('f', 'Fahrenheit', '°F', 5 / 9, 1, 273.15 - (32 * 5) / 9),
  // energy
  kcal: linear('kcal', 'Kilocalories', 'kcal', 4184, 0),
  kj: linear('kj', 'Kilojoules', 'kJ', 1000, 0),
  // speed (m/s)
  kmh: linear('kmh', 'Kilometres per hour', 'km/h', 1000 / 3600, 1),
  mph: linear('mph', 'Miles per hour', 'mph', 1609.344 / 3600, 1),
  // pace (s/m)
  min_per_km: compound('min_per_km', 'Minutes per km', [
    { symbol: 'min', factor: 60 / 1000, decimals: 0 },
    { symbol: 's/km', factor: 1 / 1000, decimals: 0, max: 60 },
  ]),
  min_per_mi: compound('min_per_mi', 'Minutes per mile', [
    { symbol: 'min', factor: 60 / 1609.344, decimals: 0 },
    { symbol: 's/mi', factor: 1 / 1609.344, decimals: 0, max: 60 },
  ]),
  // volume (m³)
  l: linear('l', 'Litres', 'L', 0.001, 2),
  ml: linear('ml', 'Millilitres', 'mL', 0.000001, 0),
  fl_oz: linear('fl_oz', 'US fluid ounces', 'fl oz', 0.0000295735295625, 1),
  // food mass (g: food amounts stay in grams, lifestyle 2.2, since nutrients are per 100 g)
  g: linear('g', 'Grams', 'g', 1, 0),
  oz: linear('oz', 'Ounces', 'oz', 28.349523125, 1),
  // power (W), for basal metabolic rate
  w: linear('w', 'Watts', 'W', 1, 0),
} as const satisfies Record<string, Unit>;
export type UnitId = keyof typeof UNITS;

export interface Quantity {
  id: string;
  label: string;
  /** What it is used for, shown under the label in preferences. */
  hint: string;
  /** The SI base the stored number is in. */
  si: string;
  /** Units the user may pick for this quantity (custom system). First = metric default. */
  units: readonly UnitId[];
  metric: UnitId;
  imperial: UnitId;
}

const q = <const U extends readonly UnitId[]>(x: Omit<Quantity, 'units'> & { units: U }) => x;

/**
 * Semantic quantities. Order = display order in preferences.
 * Ids are persisted (preferences, future metric definitions) — never rename.
 */
export const QUANTITIES = [
  q({ id: 'load', label: 'Load', hint: 'Weight lifted, added or assisting', si: 'kg', units: ['kg', 'lb'], metric: 'kg', imperial: 'lb' }),
  q({ id: 'body_mass', label: 'Body weight', hint: 'Your weight', si: 'kg', units: ['kg', 'lb', 'st_lb'], metric: 'kg', imperial: 'lb' }),
  q({ id: 'body_length', label: 'Body measurements', hint: 'Height, waist, arms, chest…', si: 'm', units: ['cm', 'in'], metric: 'cm', imperial: 'in' }),
  q({ id: 'distance', label: 'Distance', hint: 'Runs, rides, walks', si: 'm', units: ['km', 'mi', 'm'], metric: 'km', imperial: 'mi' }),
  q({ id: 'pace', label: 'Pace', hint: 'Time per distance', si: 's/m', units: ['min_per_km', 'min_per_mi'], metric: 'min_per_km', imperial: 'min_per_mi' }),
  q({ id: 'speed', label: 'Speed', hint: 'Distance per time', si: 'm/s', units: ['kmh', 'mph'], metric: 'kmh', imperial: 'mph' }),
  q({ id: 'duration', label: 'Duration', hint: 'Sets, rests, sessions', si: 's', units: ['clock'], metric: 'clock', imperial: 'clock' }),
  q({ id: 'energy', label: 'Energy', hint: 'Calories burned and eaten', si: 'J', units: ['kcal', 'kj'], metric: 'kcal', imperial: 'kcal' }),
  q({ id: 'temperature', label: 'Temperature', hint: 'Weather, sauna, cold plunge', si: 'K', units: ['c', 'f'], metric: 'c', imperial: 'f' }),
  q({ id: 'fluid_volume', label: 'Fluids', hint: 'Water intake', si: 'm³', units: ['l', 'ml', 'fl_oz'], metric: 'l', imperial: 'fl_oz' }),
  q({ id: 'food_mass', label: 'Food', hint: 'Portions you eat', si: 'g', units: ['g', 'oz'], metric: 'g', imperial: 'oz' }),
] as const;

/**
 * Quantities with no unit preference, stored as lookup rows beside QUANTITIES: plain counts (reps,
 * levels) and power (basal metabolic rate, W).
 */
export const FIXED_QUANTITIES = [
  { id: 'count', si: '1', units: [] },
  { id: 'power', si: 'W', units: ['w'] },
] as const satisfies readonly { id: string; si: string; units: readonly UnitId[] }[];

export type QuantityId = (typeof QUANTITIES)[number]['id'];
export const QUANTITY_IDS = QUANTITIES.map((x) => x.id) as [QuantityId, ...QuantityId[]];
export const quantity = (id: QuantityId): Quantity => QUANTITIES.find((x) => x.id === id)!;

// ── preferences ────────────────────────────────────────────────────────────────

export const UNIT_SYSTEMS = ['metric', 'imperial', 'custom'] as const;
export type UnitSystem = (typeof UNIT_SYSTEMS)[number];

/**
 * Stored on the profile. With `system: 'custom'`, `custom` names a unit for every quantity: a
 * quantity added later needs a migration that fills it in on stored profiles (ADR 0031).
 */
export const unitPrefsSchema = z
  .object({
    system: z.enum(UNIT_SYSTEMS),
    custom: z.partialRecord(z.enum(QUANTITY_IDS), z.string()).default({}),
  })
  .superRefine((p, ctx) => {
    if (p.system === 'custom') {
      for (const qid of QUANTITY_IDS) {
        if (!(qid in p.custom)) ctx.addIssue({ code: 'custom', path: ['custom', qid], message: `custom units name no unit for ${qid}` });
      }
    }
    for (const [qid, uid] of Object.entries(p.custom)) {
      if (!(quantity(qid as QuantityId).units as readonly string[]).includes(uid as string)) {
        ctx.addIssue({ code: 'custom', path: ['custom', qid], message: `${uid} is not a unit of ${qid}` });
      }
    }
  });
export type UnitPrefs = z.infer<typeof unitPrefsSchema>;

export type ResolvedUnits = Record<QuantityId, UnitId>;

export function resolveUnits(prefs: UnitPrefs | null | undefined): ResolvedUnits {
  const system = prefs?.system ?? 'metric';
  return Object.fromEntries(
    QUANTITIES.map((qt) => {
      const unit: UnitId =
        system === 'imperial' ? qt.imperial : system === 'custom' ? (prefs!.custom[qt.id] as UnitId) : qt.metric;
      return [qt.id, unit];
    }),
  ) as ResolvedUnits;
}

// ── conversion ─────────────────────────────────────────────────────────────────

export const toSI = (unit: UnitId, value: number): number => {
  const u: Unit = UNITS[unit];
  return value * u.factor + (u.offset ?? 0);
};

export const fromSI = (unit: UnitId, si: number): number => {
  const u: Unit = UNITS[unit];
  return (si - (u.offset ?? 0)) / u.factor;
};

const round = (v: number, decimals: number) => {
  const p = 10 ** decimals;
  return Math.round(v * p) / p;
};

/** Split an SI value into display parts. Linear units → one part. Carries rounding overflow (5 ft 12 in → 6 ft 0 in). `typed`: a number the user put in, not one worked out from others. */
export function splitSI(unit: UnitId, si: number, typed = false): number[] {
  const u: Unit = UNITS[unit];
  if (!u.parts) {
    const v = fromSI(unit, si);
    const whole = round(v, (typed && u.exact) || u.decimals);
    return [Math.abs(whole - v) < 1e-9 ? whole : round(v, u.decimals)];
  }
  const parts = u.parts;
  const out: number[] = [];
  let rest = si;
  parts.forEach((p, i) => {
    if (i === parts.length - 1) out.push(round(rest / p.factor, p.decimals));
    else {
      const whole = Math.floor(rest / p.factor + 1e-9);
      out.push(whole);
      rest -= whole * p.factor;
    }
  });
  for (let i = parts.length - 1; i > 0; i--) {
    const max = parts[i]!.max;
    if (max !== undefined && out[i]! >= max) {
      out[i] = round(out[i]! - max, parts[i]!.decimals);
      out[i - 1]! += 1;
    }
  }
  return out;
}

/** Inverse of splitSI. */
export function joinToSI(unit: UnitId, parts: readonly number[]): number {
  const u: Unit = UNITS[unit];
  if (!u.parts) return toSI(unit, parts[0] ?? 0);
  return u.parts.reduce((sum, p, i) => sum + (parts[i] ?? 0) * p.factor, 0);
}

/** "82.5 kg", "5 ft 11 in", "1:05:00", "5:30 min/km". */
export function formatSI(unit: UnitId, si: number, typed = false): string {
  const u: Unit = UNITS[unit];
  const parts = splitSI(unit, si, typed);
  if (unit === 'clock') {
    const [h, m, s] = parts as [number, number, number];
    const mm = String(m).padStart(2, '0');
    const ss = String(s).padStart(2, '0');
    return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
  }
  if (unit === 'min_per_km' || unit === 'min_per_mi') {
    return `${parts[0]}:${String(parts[1]).padStart(2, '0')} ${unit === 'min_per_km' ? 'min/km' : 'min/mi'}`;
  }
  if (!u.parts) return `${parts[0]!.toLocaleString('en', { maximumFractionDigits: u.exact ?? u.decimals })} ${u.symbol}`;
  return u.parts.map((p, i) => `${parts[i]} ${p.symbol}`).join(' ');
}
