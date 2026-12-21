/**
 * Packaged foods by barcode (lifestyle D-4, 2.5): the user's own foods first, then Open Food Facts'
 * product API, looked up online. A found product becomes a draft of the user's own food (source
 * `off`, sourceRef the barcode) with Open Food Facts' attribution (ODbL, X-10); we never copy the
 * database in bulk. The mapping is pure and tested; `lookupBarcode` is the one network call.
 */
import { DIET, NUTRIENTS, toSI, type NutrientId } from '@swole/shared';
import type { FoodDraft } from './foodDraft';

/** Open Food Facts' product endpoint (API v2), asking only for the fields we map. */
const PRODUCT_URL = 'https://world.openfoodfacts.org/api/v2/product';
const FIELDS = 'product_name,brands,quantity,serving_quantity,nutriments';

/**
 * Open Food Facts nutriment keys (per 100 g or ml, normalised to grams for masses) and ours. Energy
 * comes in kJ (energy-kj_100g) or kcal. Alcohol is left out: Open Food Facts gives it in % vol.
 */
const MAP: [string, NutrientId][] = [
  ['proteins_100g', 'protein_g'],
  ['fat_100g', 'fat_g'],
  ['saturated-fat_100g', 'saturated_fat_g'],
  ['monounsaturated-fat_100g', 'monounsaturated_fat_g'],
  ['polyunsaturated-fat_100g', 'polyunsaturated_fat_g'],
  ['trans-fat_100g', 'trans_fat_g'],
  ['cholesterol_100g', 'cholesterol_mg'],
  ['carbohydrates_100g', 'carbohydrate_g'],
  ['sugars_100g', 'sugars_g'],
  ['added-sugars_100g', 'added_sugars_g'],
  ['fiber_100g', 'fibre_g'],
  ['sodium_100g', 'sodium_mg'],
  ['potassium_100g', 'potassium_mg'],
  ['calcium_100g', 'calcium_mg'],
  ['iron_100g', 'iron_mg'],
  ['magnesium_100g', 'magnesium_mg'],
  ['zinc_100g', 'zinc_mg'],
  ['vitamin-a_100g', 'vitamin_a_ug'],
  ['vitamin-c_100g', 'vitamin_c_mg'],
  ['vitamin-d_100g', 'vitamin_d_ug'],
  ['vitamin-b12_100g', 'vitamin_b12_ug'],
  ['caffeine_100g', 'caffeine_mg'],
];

/** Grams to the key's own unit (g, mg, µg). */
const fromGrams = (id: NutrientId, g: number) => {
  const unit = NUTRIENTS.find((n) => n.id === id)!.unit;
  return unit === 'mg' ? g * 1e3 : unit === 'ug' ? g * 1e6 : g;
};

interface OffProduct {
  product_name?: string;
  brands?: string;
  quantity?: string;
  serving_quantity?: number | string;
  nutriments?: Record<string, number | string | undefined>;
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/** A product's draft of the user's own food, or null when it lists no energy (it can't be logged then). */
export function offToDraft(p: OffProduct, barcode: string): FoodDraft | null {
  const n = p.nutriments ?? {};
  const kj = num(n['energy-kj_100g']);
  const kcal = num(n['energy-kcal_100g']);
  const energy = kj != null ? toSI('kj', kj) : kcal != null ? toSI('kcal', kcal) : null;
  if (energy == null) return null;
  const values: FoodDraft['values'] = { energy_j: energy };
  for (const [key, id] of MAP) {
    const v = num(n[key]);
    if (v != null) values[id] = fromGrams(id, v);
  }
  // Drinks are sold by volume: their "100 g" values are per 100 ml.
  const unit = /\b\d+(?:[.,]\d+)?\s*(ml|cl|l)\b/i.test(p.quantity ?? '') ? 'ml' : 'g';
  const serve = num(p.serving_quantity);
  const name = (p.product_name ?? '').trim() || `Product ${barcode}`;
  return {
    name: name.slice(0, 120),
    brand: p.brands?.split(',')[0]?.trim().slice(0, 80) || null,
    barcode,
    basis: { amount: DIET.foodBasisAmount, unit },
    values,
    // Every value came from Open Food Facts' community data: each is highlighted for the user to check against the pack (2.10 Scan).
    read: Object.keys(values) as NutrientId[],
    portions: serve ? [{ measureId: null, label: 'Serving', basisAmount: serve }] : [],
    source: 'off',
    sourceRef: barcode,
    note: 'From Open Food Facts (ODbL). Check each highlighted value against the pack, then save it as your own food.',
  };
}

export type BarcodeLookup = { kind: 'found'; draft: FoodDraft } | { kind: 'unknown' } | { kind: 'no_energy' } | { kind: 'offline' };

/** The app as Open Food Facts' User-Agent names it: its version and platform. */
export interface OffClient {
  version: string;
  platform: 'android' | 'ios';
}

/** Looks a barcode up on Open Food Facts, with a User-Agent naming the app, its version and platform, as their API asks. */
export async function lookupBarcode(barcode: string, client: OffClient, fetcher: typeof fetch = fetch): Promise<BarcodeLookup> {
  let res: Response;
  try {
    res = await fetcher(`${PRODUCT_URL}/${barcode}?fields=${FIELDS}`, { headers: { 'User-Agent': `Swole/${client.version} (${client.platform === 'ios' ? 'iOS' : 'Android'} app; food logging)` } });
  } catch {
    return { kind: 'offline' };
  }
  if (res.status === 404) return { kind: 'unknown' };
  if (!res.ok) return { kind: 'offline' };
  const body = (await res.json()) as { status?: number; product?: OffProduct };
  if (body.status !== 1 || !body.product) return { kind: 'unknown' };
  const draft = offToDraft(body.product, barcode);
  return draft ? { kind: 'found', draft } : { kind: 'no_energy' };
}
