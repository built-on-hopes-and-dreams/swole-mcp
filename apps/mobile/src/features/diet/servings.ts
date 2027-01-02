/**
 * How much "a roti", "2 eggs", "a small banana" or "a bowl of dal" is (ADR 0121). Each of the foods people eat most was judged by a
 * large language model, a food at a time (`servings.json`): what one of it is called and weighs, a small and a large one, a katori
 * full and a piece. Where the food table already lists that portion, it is that portion; everywhere else it is grams. RN-free.
 */
import { MEASURE_ML, type BasisUnit, type SaidFood } from '@swole/shared';

/** What one is called, its grams, a small one, a large one, a katori full and a piece (0: not served so), and which listed portion it is, if one. */
type Row = readonly [noun: string, grams: number, small: number, large: number, katori: number, piece: number, listed?: number];
let shipped: Record<string, Row> | undefined;
// eslint-disable-next-line @typescript-eslint/no-require-imports
export const servings = (): Record<string, Row> => (shipped ??= require('./servings.json') as Record<string, Row>);

export interface Portion {
  /** Null: no portion the food lists, so it is logged as an amount. */
  id: string | null;
  label: string;
  basisAmount: number;
}
export interface ListedPortion extends Portion {
  id: string;
  measureId: string | null;
}
/** What the measures of a food are worked out from. */
export interface Served {
  id: string;
  basisAmount: number;
  basisUnit: BasisUnit;
  portions: readonly ListedPortion[];
}
const rowOf = (f: Served): Row | undefined => (f.basisUnit === 'g' ? servings()[f.id] : undefined);
/** Whole grams, and tenths of the small ones. */
const tidy = (x: number) => (x < 20 ? Math.round(x * 10) / 10 : Math.round(x));
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** One of a food, as anyone means it by its name alone; null: nobody judged it and it lists no portion. */
export function usualPortion(f: Served): Portion | null {
  const row = rowOf(f);
  if (!row) return f.portions[0] ?? null;
  const listed = row[6] === undefined ? undefined : f.portions[row[6]];
  // The table may have changed since it was judged.
  return listed && Math.abs(listed.basisAmount - row[1]) < 0.01 ? { ...listed, label: capital(row[0]) } : { id: null, label: capital(row[0]), basisAmount: row[1] };
}

/** Two portions of one name are two when they weigh differently. */
export const portionKey = (p: Portion): string => `${p.label.toLowerCase()} ${Math.round(p.basisAmount * 10)}`;

/** Every way to say how much of a food, the usual one first; the basis unit itself is not among them. */
export function portionsOf(f: Served): Portion[] {
  const row = rowOf(f);
  const usual = usualPortion(f);
  const out: Portion[] = [];
  const add = (p: Portion | null) => {
    if (p && !out.some((x) => portionKey(x) === portionKey(p) || (p.id && x.id === p.id))) out.push(p);
  };
  add(usual);
  if (row && usual && row[2] < row[1]) add({ id: null, label: `Small ${row[0]}`, basisAmount: row[2] });
  if (row && usual && row[3] > row[1]) add({ id: null, label: `Large ${row[0]}`, basisAmount: row[3] });
  for (const p of f.portions) add(p);
  if (row && row[4] > 0) add({ id: null, label: 'Katori', basisAmount: row[4] });
  if (row && row[5] > 0 && Math.abs(row[5] - row[1]) > 0.5) add({ id: null, label: 'Piece', basisAmount: row[5] });
  return out;
}

/** Weights and volumes people say, in the basis unit they come to. Definitions, not guesses. */
const GRAMS: Record<string, number> = { g: 1, kg: 1000, oz: 28.35, lb: 453.6 };
const ML: Record<string, number> = { ml: 1, l: 1000, ...MEASURE_ML };

/** From so many of a thing on, and when they come to more than this many grams, the number was the grams. */
const MANY = 20;
const HEAVY = 1000;

export interface Amount {
  /** Null: an amount of the basis unit. */
  portion: Portion | null;
  quantity: number;
  /**
   * `said`: it was said. `usual`: nothing said how much, or not in a measure this food comes in, so it is the usual one. `check`:
   * what was said can't be turned into an amount of this food, so it waits for the user.
   */
  from: 'said' | 'usual' | 'check';
}

/** Whether anyone said what one of it weighs. */
const judged = (f: Served) => !!rowOf(f) || f.portions.length > 0 || f.basisUnit === 'unit';

/**
 * How much of a food was said. `like`: the other foods found for the same words, nearest first. A food nobody judged, or one that
 * doesn't come in the measure that was said, weighs what the nearest of them that does weighs.
 */
export function amountAmong(f: Served, said: Pick<SaidFood, 'amount' | 'unit' | 'size'>, like: readonly Served[] = []): Amount {
  const own = amountOf(f, said);
  if (own.from === 'check' || (own.from === 'said' && (judged(f) || !own.portion && GRAMS[said.unit ?? ''])) || (said.unit === null && judged(f))) return own;
  for (const g of like) {
    if (g.id === f.id || g.basisUnit !== f.basisUnit || !judged(g)) continue;
    const a = amountOf(g, said);
    if (a.from === 'check' || (said.unit && a.from !== 'said')) continue;
    return a.portion ? { ...a, portion: { ...a.portion, id: null } } : a;
  }
  return judged(f) ? own : { ...own, quantity: f.basisAmount, portion: null, from: 'check' };
}
/** How much of a food was said, by itself. */
export function amountOf(f: Served, said: Pick<SaidFood, 'amount' | 'unit' | 'size'>): Amount {
  const row = rowOf(f);
  const usual = usualPortion(f);
  const n = said.amount ?? 1;
  const { unit } = said;
  const noun = row?.[0].split(' ').pop();
  // A small or a large one, in whichever measure: as its own weights differ.
  const sized = (p: Portion): Portion => {
    const own = row && said.size === 'small' ? row[2] / row[1] : row && said.size === 'large' ? row[3] / row[1] : 1;
    // Bowls and glasses differ less in size than foods do.
    const by = unit && p.label !== usual?.label ? Math.sqrt(own) : own;
    return by === 1 ? p : { id: null, label: `${capital(said.size!)} ${p.label.toLowerCase()}`, basisAmount: tidy(p.basisAmount * by) };
  };
  const one = (p: Portion | null, from: Amount['from']): Amount => (p ? { portion: sized(p), quantity: n, from } : { portion: null, quantity: f.basisAmount * n, from });
  const grams = unit ? GRAMS[unit] : undefined;
  const weighed = !!grams || unit === 'ml' || unit === 'l';
  // "g paneer": the number isn't there yet.
  if (weighed && said.amount == null) return one(usual, 'usual');
  // A tablet, a bar, a serving of your own recipe: counted, whatever it was called.
  if (f.basisUnit === 'unit' && !weighed) return one(usual, said.amount != null ? 'said' : 'usual');
  if (grams) return f.basisUnit === 'g' ? { portion: null, quantity: n * grams, from: 'said' } : { ...one(usual, 'check'), quantity: usual ? 1 : f.basisAmount };
  if (!unit) {
    // "10 almonds" are ten of them, where "almonds" is a handful; but two curries are two katoris, not two pieces out of one.
    const poured = !!noun && ML[noun] !== undefined;
    const piece = row && row[5] > 0 && n >= 2 && row[5] !== row[1] && !poured ? { id: null, label: 'Piece', basisAmount: row[5] } : null;
    const counted = one(piece ?? usual, said.amount != null || said.size ? 'said' : 'usual');
    // "200 rice" is grams that weren't called so: nobody eats kilos of a thing by the piece.
    if (f.basisUnit === 'g' && n >= MANY && counted.portion && n * counted.portion.basisAmount > HEAVY) return { portion: null, quantity: n, from: 'check' };
    return counted;
  }
  const ml = ML[unit];
  if (f.basisUnit === 'ml' && ml) return unit === 'ml' || unit === 'l' ? { portion: null, quantity: n * ml, from: 'said' } : one({ id: null, label: capital(unit), basisAmount: ml }, 'said');
  // The measure that was said, if the food comes in it.
  const listed = f.portions.find((p) => p.measureId === unit);
  if (usual && noun === unit) return one(usual, 'said');
  if (listed) return one(listed, 'said');
  // Any other bowl or spoon, by what a katori of it weighs, or the spoon or cup the food is known by.
  const known: [grams: number, ml: number | undefined][] = [[row?.[4] ?? 0, MEASURE_ML.katori], [usual?.basisAmount ?? 0, noun ? ML[noun] : undefined], ...f.portions.map((p): [number, number | undefined] => [p.basisAmount, p.measureId ? ML[p.measureId] : undefined])];
  const full = known.find(([g, holds]) => g > 0 && holds);
  if (ml && full) {
    const each = (full[0] / full[1]!) * ml;
    return unit === 'ml' || unit === 'l' ? { portion: null, quantity: tidy(n * each), from: 'said' } : one({ id: null, label: capital(unit), basisAmount: tidy(each) }, 'said');
  }
  if ((unit === 'piece' || unit === 'slice') && row && row[5] > 0) return one({ id: null, label: capital(unit), basisAmount: row[5] }, 'said');
  const plate = f.portions.find((p) => p.measureId === 'plate') ?? (noun === 'plate' ? usual : null);
  if (unit === 'half_plate' && plate) return one({ id: null, label: 'Half plate', basisAmount: plate.basisAmount / 2 }, 'said');
  if (unit === 'ml' || unit === 'l') return { ...one(usual, 'check'), quantity: usual ? 1 : f.basisAmount };
  return one(usual, 'usual');
}
