// Builds every derived form of the food catalogue (lifestyle 2.5, ADR 0053) from data/foods:
//   source/foods.ndjson.gz        the open tables (swole-gpt's pinned extract; AFCD dropped, O-2)
//   indian/ingredients.ts, dishes.ts   the Indian dish set as recipes of open-table rows (O-1 (b))
//   supplements.ts                the starter supplement list (D-11)
//   measures.ts                   our measures table and the rules attaching it by category
// into:
//   data/foods/catalog-lock.json  each food's revision and the release that last changed it: catalogue
//                                 foods are immutable revisions, so a changed value is a new revision,
//                                 numbered the same on the server and in the food pack
//   data/foods/retired.json       foods that left the source, kept as tombstones pointing to their
//                                 replacement (data/foods/replacements.json)
//   supabase/seeds/20_foods_v<N>.sql   rows of app.foods and its children, release N
//   apps/mobile/src/features/diet/food-pack.json   the pack's manifest (release, hash, layout, counts)
//   apps/mobile/assets/foods/food-pack.db          the food pack, bundled in the app (O-3); written again
//                                                  only when its release's hash changes
// Run: npm run foods:build   (check: npm run foods:check, also in npm test; acceptance: npm run foods:accept)
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { CATALOGUE_ACCOUNT, DIET, HOUSEHOLD_MEASURES, KCAL, NUTRIENT_IDS, recipeValues, uuidv5, type NutrientId, type Nutrients, type VectorPack } from '@swole/shared';
import { CATALOG_DDL, CATALOG_SCHEMA_HASH } from '../../apps/mobile/src/data/mirror.gen.ts';
import { DISHES, type Dish } from '../../data/foods/indian/dishes.ts';
import { DERIVED, DERIVED_SOURCES, INGREDIENTS, type IngredientKey } from '../../data/foods/indian/ingredients.ts';
import { INGREDIENT_ALIASES } from '../../data/foods/aliases.ts';
import { MEASURE_RULES, MEASURE_SIZES } from '../../data/foods/measures.ts';
import { SUPPLEMENTS } from '../../data/foods/supplements.ts';
import { COOKED_AS, MILK_HEATED, RETENTION, UNCOOKED, YIELDS, type RetentionCode } from '../../data/foods/cooking.ts';
import { foodVectorProblems, readFoodVectors } from './embed.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SOURCE = join(root, 'data/foods/source/foods.ndjson.gz');
const LOCK = join(root, 'data/foods/catalog-lock.json');
const RETIRED = join(root, 'data/foods/retired.json');
const REPLACEMENTS = join(root, 'data/foods/replacements.json');
const SEED_DIR = join(root, 'supabase/seeds');
export const MANIFEST = join(root, 'apps/mobile/src/features/diet/food-pack.json');
export const PACK = join(root, 'apps/mobile/assets/foods/food-pack.db');
const SEED_FILE = /^20_foods_v\d+\.sql$/;
export const seedName = (version: number) => `20_foods_v${version}.sql`;
/** The food vectors' seed (scripts/foods/embed.ts): named by release and contents, since an applied seed never runs again. */
const VECTOR_SEED_FILE = /^20_foods_v\d+\.vectors-[0-9a-f]{8}\.sql$/;

/** How the build stores foods: part of the hash, so a new storage shape is a new release. */
const FORMAT = 'rows-1';

// ── the source rows ─────────────────────────────────────────────────────────────────────────────

interface SourceRow {
  id: string;
  sourceId: string;
  sourceFoodId: string;
  name: string;
  nutrientsPer100g: Record<string, number>;
  category?: string;
  measures?: { label: string; grams: number }[];
}

/** Dataset (row id prefix) → our food source id and food id prefix. AFCD is dropped (O-2: share-alike). */
const DATASETS: Record<string, { source: string; prefix: string } | null> = {
  'usda-sr': { source: 'usda_sr', prefix: 'usda-sr' },
  'usda-fdn': { source: 'usda_fdc', prefix: 'usda-fdc' },
  cnf: { source: 'cnf', prefix: 'cnf' },
  cofid: { source: 'cofid', prefix: 'cofid' },
  bls: { source: 'bls', prefix: 'bls' },
  swiss: { source: 'fsvo', prefix: 'fsvo' },
  afcd: null,
};

/** swole-gpt's nutrient keys → ours (lifestyle 2.4): energy kcal → J; ash is not kept. */
const KEY_MAP: Record<string, NutrientId | null> = {
  energy_kcal: 'energy_j',
  fiber_g: 'fibre_g',
  fat_saturated_g: 'saturated_fat_g',
  fat_monounsaturated_g: 'monounsaturated_fat_g',
  fat_polyunsaturated_g: 'polyunsaturated_fat_g',
  fat_trans_g: 'trans_fat_g',
  vitamin_a_rae_ug: 'vitamin_a_ug',
  ash_g: null,
};

/** Six significant digits: values are measurements, and a stable text keeps the hash stable. */
const round = (v: number) => (v === 0 ? 0 : Number(v.toPrecision(6)));

export function mapNutrients(per100: Record<string, number>): Nutrients {
  const out: Nutrients = {};
  for (const [k, v] of Object.entries(per100)) {
    if (!Number.isFinite(v) || v < 0) continue;
    const id = k in KEY_MAP ? KEY_MAP[k] : (k as NutrientId);
    if (id === null) continue;
    if (!NUTRIENT_IDS.includes(id)) throw new Error(`unknown nutrient key ${k}`);
    out[id] = round(id === 'energy_j' ? v * KCAL : v);
  }
  return out;
}

export const foodIdOf = (rowId: string): string | null => {
  const [ds, ref] = [rowId.slice(0, rowId.indexOf(':')), rowId.slice(rowId.indexOf(':') + 1)];
  const d = DATASETS[ds];
  if (d === undefined) throw new Error(`unknown dataset in ${rowId}`);
  return d ? `f-${d.prefix}-${ref.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}` : null;
};

/** A name the schema takes (≤120 characters), cut at a comma where one is near; the full name goes to the note. */
function fitName(name: string): { name: string; cut: boolean } {
  const n = name.trim().replace(/\s+/g, ' ');
  if (n.length <= 120) return { name: n, cut: false };
  const comma = n.lastIndexOf(',', 120);
  return { name: (comma > 60 ? n.slice(0, comma) : n.slice(0, 119)).trim(), cut: true };
}

// ── items: one food as the build sees it ────────────────────────────────────────────────────────

export interface Item {
  id: string;
  kind: 'food' | 'supplement' | 'recipe';
  sourceId: string;
  sourceRef: string | null;
  name: string;
  basisAmount: number;
  basisUnit: 'g' | 'ml' | 'unit';
  yieldG: number | null;
  servings: number | null;
  values: Nutrients;
  /** Recipe ingredients by food id, amount in the ingredient's basis unit (revisions resolved by the lock). */
  ingredients: { foodId: string; amount: number }[];
  sourceNote: string | null;
  portions: { measureId: string | null; label: string; basisAmount: number }[];
  aliases: { alias: string; lang: 'en' | 'hi' | 'hinglish' }[];
  familyId: string | null;
  familyMain: boolean;
  replacedBy: string | null;
  retired: boolean;
}

const MEASURE_LABEL = Object.fromEntries(HOUSEHOLD_MEASURES.map((m) => [m.id, m.label])) as Record<string, string>;
const label40 = (s: string) => (s.length <= 40 ? s : `${s.slice(0, 39).trimEnd()}…`);

/** USDA household measures → portions (ounces and pounds are weights, not household measures; RACC is a serving). */
function usdaPortions(measures: readonly { label: string; grams: number }[]) {
  const out: Item['portions'] = [];
  for (const m of measures) {
    const l = m.label.trim();
    if (!(m.grams > 0) || /^(oz|lb|fl oz)\b/i.test(l)) continue;
    const id = /^tbsp\b|^tablespoon/i.test(l) ? 'tablespoon' : /^tsp\b|^teaspoon/i.test(l) ? 'teaspoon' : /^cup\b/i.test(l) ? 'cup' : /^scoop\b/i.test(l) ? 'scoop' : null;
    const text = /^racc$/i.test(l) ? 'Serving (reference amount)' : l.charAt(0).toUpperCase() + l.slice(1);
    if (out.some((p) => p.label === label40(text))) continue;
    out.push({ measureId: id, label: label40(text), basisAmount: round(m.grams) });
  }
  return out;
}

/** Our measures attached by category to a row with no household measures (data/foods/measures.ts). */
function rulePortions(name: string, category: string | undefined) {
  // The name says what the food is; the category, where the row has one, must agree (coffee cake is not coffee).
  const r = MEASURE_RULES.find((r) => r.food.test(name) && !r.not?.test(name) && (!r.category || !category || r.category.test(category)));
  return (r?.measures ?? []).map((m) => {
    const size = MEASURE_SIZES[m]!;
    return { measureId: m, label: MEASURE_LABEL[m]!, basisAmount: round(size.g ?? size.ml! * r!.density) };
  });
}

const STOP = new Set(['and', 'or', 'the', 'a', 'nfs', 'ns']);
/**
 * A family's key (lifestyle 2.5): lower case, words sorted, singular, cooking state kept (it is a word).
 * Repeated words count ("cooked in skin, without salt" is not "cooked without skin, without salt").
 */
export function familyKey(name: string): string {
  const words = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w && !STOP.has(w))
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
  return words.sort().join(' ');
}

function openTableItems(rows: readonly SourceRow[]): Item[] {
  const items: Item[] = [];
  for (const r of rows) {
    const id = foodIdOf(r.id);
    if (!id) continue;
    const d = DATASETS[r.id.slice(0, r.id.indexOf(':'))]!;
    const { name, cut } = fitName(r.name);
    const usda = usdaPortions(r.measures ?? []);
    items.push({
      id,
      kind: 'food',
      sourceId: d.source,
      sourceRef: r.sourceFoodId,
      name,
      basisAmount: 100,
      basisUnit: 'g',
      yieldG: null,
      servings: null,
      values: mapNutrients(r.nutrientsPer100g),
      ingredients: [],
      sourceNote: cut ? `Full name in the source: ${r.name.trim()}` : null,
      portions: usda.length ? usda : rulePortions(r.name, r.category),
      aliases: [],
      familyId: null,
      familyMain: false,
      replacedBy: null,
      retired: false,
    });
  }
  return items;
}

/** Groups duplicates into families (≥ 2 rows with one key); the main is the first by the India source order. */
function assignFamilies(items: Item[]): void {
  const order = DIET.familyOrderIndia as readonly string[];
  const byKey = new Map<string, Item[]>();
  for (const it of items) {
    if (it.sourceId === 'indian_set' || it.sourceId === 'supplements') continue;
    const k = familyKey(it.name);
    if (k) (byKey.get(k) ?? byKey.set(k, []).get(k)!).push(it);
  }
  for (const [k, group] of byKey) {
    if (group.length < 2) continue;
    const fam = `fam-${createHash('sha256').update(k).digest('hex').slice(0, 12)}`;
    group.sort((a, b) => order.indexOf(a.sourceId) - order.indexOf(b.sourceId) || (a.id < b.id ? -1 : 1));
    group.forEach((it, i) => Object.assign(it, { familyId: fam, familyMain: i === 0 }));
  }
}

const sourceLabel = (rowId: string) => rowId.replace(':', ' ');
const langOf = (a: string): 'hi' | 'hinglish' => (/[\u0900-\u097f]/.test(a) ? 'hi' : 'hinglish');

/** The Indian set: derived ingredients, then dishes as recipes of catalogue foods (O-1 (b)). */
function indianItems(byRow: Map<string, Item>): Item[] {
  const out: Item[] = [];
  const ingredientId = new Map<IngredientKey | string, string>();
  const valuesOf = new Map<string, Item>();
  for (const it of byRow.values()) valuesOf.set(it.id, it);
  const rowFood = (rowId: string, what: string) => {
    const id = foodIdOf(rowId);
    if (!id || !valuesOf.has(id)) throw new Error(`${what}: source row ${rowId} is not in the catalogue`);
    return id;
  };
  for (const [k, row] of Object.entries(INGREDIENTS)) ingredientId.set(k, rowFood(row, `ingredient ${k}`));
  for (const [k, row] of Object.entries(DERIVED_SOURCES)) ingredientId.set(k, rowFood(row, `derived source ${k}`));
  for (const [k, d] of Object.entries(DERIVED) as [string, (typeof DERIVED)[keyof typeof DERIVED]][]) {
    const id = `f-in-ing-${k.replace(/_/g, '-')}`;
    let values: Nutrients;
    let ingredients: Item['ingredients'] = [];
    let kind: Item['kind'] = 'food';
    let yieldG: number | null = null;
    if ('dry' in d) {
      const fresh = valuesOf.get(ingredientId.get(d.dry)!)!.values;
      const dm = 100 - (fresh.water_g ?? NaN);
      if (!(dm > 0)) throw new Error(`derived ${k}: the fresh row has no water value`);
      const f = (100 - d.waterG) / dm;
      values = Object.fromEntries(Object.entries(fresh).map(([n, v]) => [n, round(n === 'water_g' ? d.waterG : v! * f)]));
    } else if ('same' in d) {
      values = { ...valuesOf.get(ingredientId.get(d.same)!)!.values };
    } else {
      kind = 'recipe';
      ingredients = Object.entries(d.mix).map(([ik, g]) => ({ foodId: ingredientId.get(ik)!, amount: g }));
      yieldG = Object.values(d.mix).reduce((a, g) => a + g, 0);
      values = recipeOf(ingredients, yieldG, valuesOf);
    }
    const it: Item = {
      id,
      kind,
      sourceId: 'indian_set',
      sourceRef: null,
      name: d.note.split(':')[0]!.replace(/^./, (c) => c.toUpperCase()),
      basisAmount: 100,
      basisUnit: 'g',
      yieldG,
      servings: null,
      values,
      ingredients,
      sourceNote: `Derived by Swole: ${d.note}. On the nutritionist review list (not yet reviewed).`,
      portions: [],
      aliases: [],
      familyId: null,
      familyMain: false,
      replacedBy: null,
      retired: false,
    };
    out.push(it);
    valuesOf.set(id, it);
    ingredientId.set(k, id);
  }
  const slugs = new Set(DISHES.map((d) => d.slug));
  for (const slug of [...Object.keys(UNCOOKED), ...Object.keys(MILK_HEATED)]) if (!slugs.has(slug)) throw new Error(`cooking.ts: no dish ${slug}`);
  for (const k of [...Object.keys(COOKED_AS), ...Object.keys(YIELDS)]) if (!ingredientId.has(k)) throw new Error(`cooking.ts: ${k} is not an ingredient`);
  for (const dish of DISHES) out.push(dishItem(dish, ingredientId, valuesOf));
  return out;
}

function recipeOf(ings: readonly { foodId: string; amount: number; retention?: Partial<Record<NutrientId, number>> }[], yieldG: number, valuesOf: Map<string, Item>): Nutrients {
  const r = recipeValues(
    ings.map((i) => {
      const f = valuesOf.get(i.foodId)!;
      return { values: f.values, basisAmount: f.basisAmount, basisUnit: f.basisUnit, amount: i.amount, retention: i.retention };
    }),
    { yieldG },
  );
  return Object.fromEntries(Object.entries(r.values).map(([n, v]) => [n, round(v!)]));
}

function dishItem(dish: Dish, ingredientId: Map<string, string>, valuesOf: Map<string, Item>): Item {
  const parts = (Object.entries(dish.ing) as [string, number][]).sort(([a], [b]) => (a < b ? -1 : 1));
  const ingredients = parts.map(([k, g]) => {
    const id = ingredientId.get(k);
    if (!id) throw new Error(`${dish.slug}: unknown ingredient ${k}`);
    return { foodId: id, amount: g };
  });
  const sum = parts.reduce((a, [, g]) => a + g, 0);
  // What cooking does to the raw ingredients this dish cooks (data/foods/cooking.ts): retention, and the yield where published.
  const uncooked = UNCOOKED[dish.slug];
  const cooked = (k: string) => uncooked !== 'all' && !uncooked?.includes(k as IngredientKey);
  const codeOf = (k: string): RetentionCode | undefined => (!cooked(k) ? undefined : /^milk/.test(k) && MILK_HEATED[dish.slug] ? MILK_HEATED[dish.slug] : COOKED_AS[k as IngredientKey]);
  const yieldOf = (k: string) => (cooked(k) ? (YIELDS[k as IngredientKey]?.factor ?? 1) : 1);
  const yieldG = dish.yield ?? round(parts.reduce((a, [k, g]) => a + g * yieldOf(k), 0));
  const withCooking = ingredients.map((i, n) => {
    const code = codeOf(parts[n]![0]);
    return code ? { ...i, retention: RETENTION[code].factors } : i;
  });
  const cites = parts.map(([k, g]) => `${k} ${round(g)} g (${k in INGREDIENTS ? sourceLabel(INGREDIENTS[k as keyof typeof INGREDIENTS]) : 'derived'}${codeOf(k) ? `; retention ${codeOf(k)}` : ''}${!dish.yield && yieldOf(k) !== 1 ? `; yield ${yieldOf(k)}` : ''})`).join('; ');
  const cooking = parts.some(([k]) => codeOf(k)) ? ' Retention: USDA Table of Nutrient Retention Factors Release 6 (codes above).' : '';
  const yields = !dish.yield && parts.some(([k]) => yieldOf(k) !== 1) ? ' Yields: Bognár 2002, BFE-R-02-03.' : '';
  const note = `Recipe by Swole, values computed from open tables: ${cites}. Pot ${round(sum)} g${dish.yield ? `, cooked weight ${dish.yield} g (water lost in cooking)` : `, cooked weight ${yieldG} g (cooked rows as measured; raw ingredients at their cooking yield)`}.${cooking}${yields} Recipe and portion weights: nutritionist review pending (O-1).`;
  if (note.length > 2000) throw new Error(`${dish.slug}: source note too long`);
  return {
    id: `f-in-${dish.slug}`,
    kind: 'recipe',
    sourceId: 'indian_set',
    sourceRef: null,
    name: dish.name,
    basisAmount: 100,
    basisUnit: 'g',
    yieldG,
    servings: null,
    values: recipeOf(withCooking, yieldG, valuesOf),
    ingredients,
    sourceNote: note,
    portions: dish.portions.map((p) => ({ measureId: p.measure, label: label40(p.label ?? MEASURE_LABEL[p.measure]!), basisAmount: p.grams })),
    aliases: [...new Set(dish.aliases.map((a) => a.trim()).filter(Boolean))].map((alias) => ({ alias, lang: langOf(alias) })),
    familyId: null,
    familyMain: false,
    replacedBy: null,
    retired: false,
  };
}

function supplementItems(valuesOf: Map<string, Item>): Item[] {
  return SUPPLEMENTS.map((s) => {
    const same = s.sameAs ? valuesOf.get(foodIdOf(s.sameAs)!) : null;
    if (s.sameAs && !same) throw new Error(`supplement ${s.slug}: ${s.sameAs} is not in the catalogue`);
    const perUnit = !same;
    return {
      id: `f-supp-${s.slug}`,
      kind: 'supplement' as const,
      sourceId: 'supplements',
      sourceRef: s.sameAs ?? null,
      name: s.name,
      basisAmount: perUnit ? 1 : 100,
      basisUnit: perUnit ? ('unit' as const) : ('g' as const),
      yieldG: null,
      servings: null,
      values: same ? { ...same.values } : (s.values as Nutrients),
      ingredients: [],
      sourceNote: s.note,
      portions: s.portions.map((p) => ({ measureId: /scoop/i.test(p.label) ? 'scoop' : null, label: label40(p.label), basisAmount: p.amount })),
      aliases: s.aliases.map((alias) => ({ alias, lang: 'en' as const })),
      familyId: null,
      familyMain: false,
      replacedBy: null,
      retired: false,
    };
  });
}

export function loadSource(): SourceRow[] {
  return gunzipSync(readFileSync(SOURCE))
    .toString('utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as SourceRow);
}

/** Every current food, sorted by id. */
export function catalogueItems(rows: readonly SourceRow[] = loadSource()): Item[] {
  const open = openTableItems(rows);
  const byId = new Map<string, Item>();
  for (const it of open) {
    if (byId.has(it.id)) throw new Error(`two source rows make food id ${it.id}`);
    byId.set(it.id, it);
  }
  assignFamilies(open);
  for (const [k, list] of Object.entries(INGREDIENT_ALIASES)) {
    const row = (INGREDIENTS as Record<string, string>)[k];
    const it = row ? byId.get(foodIdOf(row)!) : undefined;
    if (!it) throw new Error(`aliases.ts: ${k} is not an ingredient of the catalogue`);
    for (const alias of list) if (!it.aliases.some((a) => a.alias === alias)) it.aliases.push({ alias, lang: langOf(alias) });
  }
  const indian = indianItems(byId);
  const valuesOf = new Map([...byId, ...indian.map((i) => [i.id, i] as const)]);
  const supps = supplementItems(valuesOf);
  const all = [...open, ...indian, ...supps];
  const ids = new Set<string>();
  for (const it of all) {
    if (ids.has(it.id)) throw new Error(`food id ${it.id} is made twice`);
    ids.add(it.id);
  }
  return all.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// ── the lock: revisions and releases ────────────────────────────────────────────────────────────

/** [revision, revision hash, item hash, release that last changed the item, release that made the revision] */
type LockEntry = [number, string, string, number, number];
export interface Lock {
  version: number;
  hash: string;
  /** Release → the day it was built (each revision's created_at). */
  released: Record<string, string>;
  foods: Record<string, LockEntry>;
}
const h = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 12);

export interface Revisioned extends Item {
  revision: number;
  catalogRev: number;
  createdAt: string;
  ingredientRefs: { foodId: string; revision: number; amount: number }[];
}

export interface FoodBuild {
  version: number;
  hash: string;
  /** The pack's identity: the release hash, and the vectors' when there are any. */
  packHash: string;
  foods: Revisioned[];
  /** The meaning vectors (data/foods/vectors.json), null until they are first made. */
  vectors: VectorPack | null;
  files: Record<string, string>;
}

/** The foods that get a meaning vector: the catalogue's live foods, by the text search shows. */
export const vectorFoods = (foods: readonly Revisioned[]) => foods.filter((f) => !f.retired).map((f) => ({ id: f.id, name: f.name, aliases: f.aliases.map((a) => a.alias) }));

function readJson<T>(path: string, empty: T): T {
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : empty;
}

export const EMPTY_LOCK: Lock = { version: 0, hash: '', released: {}, foods: {} };

/** The build from data/foods; tests pass items and the lock in place of the files. */
export function buildFoods(
  o: { items?: Item[]; lock?: Lock; retired?: Item[]; replacements?: Record<string, string>; today?: string; vectors?: VectorPack | null } = {},
): FoodBuild & { lock: Lock } {
  const today = o.today ?? new Date().toISOString().slice(0, 10);
  const items = o.items ?? catalogueItems();
  const lock = o.lock ?? readJson<Lock>(LOCK, EMPTY_LOCK);
  const retiredBefore = o.retired ?? readJson<Item[]>(RETIRED, []);
  const replacements = o.replacements ?? readJson<Record<string, string>>(REPLACEMENTS, {});
  const current = new Set(items.map((i) => i.id));

  // Foods that left the source: tombstones, each pointing to its replacement.
  const retired = new Map(retiredBefore.filter((r) => !current.has(r.id)).map((r) => [r.id, r]));
  const gone = Object.keys(lock.foods).filter((id) => !current.has(id) && !retired.has(id));
  if (gone.length) throw new Error(`foods left the source with no tombstone (add them to data/foods/retired.json from the last seed, with their replacement in replacements.json): ${gone.slice(0, 10).join(', ')}`);
  for (const [from, to] of Object.entries(replacements)) {
    if (current.has(from)) throw new Error(`replacements.json: ${from} is still in the catalogue`);
    if (!retired.has(from)) throw new Error(`replacements.json: ${from} was never in the catalogue`);
    if (!current.has(to)) throw new Error(`replacements.json: ${from} → ${to}, which is not in the catalogue`);
  }
  const tombstones = [...retired.values()].map((r) => ({ ...r, retired: true, replacedBy: replacements[r.id] ?? null }));

  // Revisions in dependency order (an ingredient's revision is part of its recipe's revision).
  const all = [...items, ...tombstones];
  const byId = new Map(all.map((i) => [i.id, i]));
  const out = new Map<string, Revisioned>();
  const pending: Revisioned[] = [];
  const resolve = (it: Item, stack: string[] = []): Revisioned => {
    const done = out.get(it.id);
    if (done) return done;
    if (stack.includes(it.id)) throw new Error(`recipe cycle: ${[...stack, it.id].join(' → ')}`);
    const ingredientRefs = it.ingredients.map((i) => ({ foodId: i.foodId, revision: resolve(byId.get(i.foodId)!, [...stack, it.id]).revision, amount: i.amount }));
    const revContent = { name: it.name, basisAmount: it.basisAmount, basisUnit: it.basisUnit, yieldG: it.yieldG, servings: it.servings, values: it.values, ingredientRefs, sourceNote: it.sourceNote };
    const revHash = h(revContent);
    const itemHash = h({ revHash, kind: it.kind, sourceId: it.sourceId, sourceRef: it.sourceRef, portions: it.portions, aliases: it.aliases, familyId: it.familyId, familyMain: it.familyMain, replacedBy: it.replacedBy, retired: it.retired });
    const prev = lock.foods[it.id];
    const revision = !prev ? 1 : prev[1] === revHash ? prev[0] : prev[0] + 1;
    const r: Revisioned = { ...it, revision, catalogRev: prev && prev[2] === itemHash ? prev[3] : -1, createdAt: '', ingredientRefs };
    madeIn.set(it.id, prev && prev[0] === revision ? prev[4] : -1);
    out.set(it.id, r);
    pending.push(r);
    lockNext[it.id] = [revision, revHash, itemHash, r.catalogRev, -1];
    return r;
  };
  const lockNext: Record<string, LockEntry> = {};
  const madeIn = new Map<string, number>();
  for (const it of all) resolve(it);

  const hash = h({ format: FORMAT, foods: Object.entries(lockNext).sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, e]) => [id, e[1], e[2]]) });
  const version = lock.hash === hash ? lock.version : lock.version + 1;
  const released = { ...lock.released };
  if (!released[version]) released[version] = today;
  for (const r of pending) {
    if (r.catalogRev === -1) r.catalogRev = version;
    const made = madeIn.get(r.id)! === -1 ? version : madeIn.get(r.id)!;
    lockNext[r.id]![3] = r.catalogRev;
    lockNext[r.id]![4] = made;
    r.createdAt = `${released[made]}T00:00:00.000Z`;
  }
  const foods = [...out.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const nextLock: Lock = { version, hash, released, foods: Object.fromEntries(Object.entries(lockNext).sort(([a], [b]) => (a < b ? -1 : 1))) };

  const files: Record<string, string> = {};
  files[LOCK] = `{"version":${version},"hash":"${hash}","released":${JSON.stringify(released)},"foods":{\n${Object.entries(nextLock.foods)
    .map(([id, e]) => `${JSON.stringify(id)}:${JSON.stringify(e)}`)
    .join(',\n')}\n}}\n`;
  if (tombstones.length || existsSync(RETIRED)) files[RETIRED] = `${JSON.stringify(tombstones.map(({ retired: _, replacedBy: __, ...r }) => r), null, 1)}\n`;
  files[join(SEED_DIR, seedName(version))] = seedSql(version, foods);
  files[MANIFEST] = `${JSON.stringify(manifest(version, hash, foods), null, 2)}\n`;
  const vectors = o.vectors !== undefined ? o.vectors : readFoodVectors();
  let packHash = hash;
  if (vectors) {
    const problems = foodVectorProblems(vectors, vectorFoods(foods));
    if (problems.length) throw new Error(`data/foods/vectors.json:\n  ${problems.join('\n  ')}`);
    const seed = vectorSeed(version, vectors, foods);
    files[join(SEED_DIR, seed.name)] = seed.sql;
    packHash = h({ hash, vectors: seed.name });
  }
  return { version, hash, packHash, foods, vectors, files, lock: nextLock };
}

function manifest(version: number, hash: string, foods: readonly Revisioned[]) {
  const count = (pred: (f: Revisioned) => boolean) => foods.filter(pred).length;
  const coverage = Object.fromEntries(NUTRIENT_IDS.map((n) => [n, count((f) => !f.retired && f.values[n] != null)]));
  return {
    version,
    hash,
    schemaHash: CATALOG_SCHEMA_HASH,
    foods: count((f) => !f.retired),
    retired: count((f) => f.retired),
    bySource: Object.fromEntries([...new Set(foods.map((f) => f.sourceId))].sort().map((s) => [s, count((f) => f.sourceId === s && !f.retired)])),
    families: new Set(foods.map((f) => f.familyId).filter(Boolean)).size,
    coverage,
  };
}

/** The live foods' vectors as rows of food_search_vectors (the pack's, and the seed's). */
export function vectorRows(vectors: VectorPack, foods: readonly Revisioned[]) {
  return vectorFoods(foods).map((f) => {
    const v = vectors.rows[f.id]!;
    return { owner_id: CATALOGUE_ACCOUNT, food_id: f.id, model: vectors.model, text_hash: v.textHash, scale: v.scale, data: v.data };
  });
}

/** The seed storing the vectors in app.food_search_vectors, which GET /v1/catalog/foods sends with a changed food. */
export function vectorSeed(version: number, vectors: VectorPack, foods: readonly Revisioned[]): { name: string; sql: string } {
  const body = JSON.stringify(vectorRows(vectors, foods).map((r) => [r.food_id, r.text_hash, r.scale, r.data]));
  if (body.includes('$vectors$')) throw new Error('vector text contains the dollar-quote tag');
  const name = `20_foods_v${version}.vectors-${createHash('sha256').update(`${vectors.model}\n${body}`).digest('hex').slice(0, 8)}.sql`;
  const sql = `-- GENERATED by scripts/foods/build.ts from data/foods/vectors.json (npm run foods:embed). Do not edit.
-- Meaning-search vectors of food release ${version} (${vectors.model}). A vector whose text_hash no longer
-- matches its food is ignored by the phone. Safe to run any number of times.
insert into app.food_search_vectors (owner_id, food_id, model, text_hash, scale, data)
select '${CATALOGUE_ACCOUNT}', v->>0, '${vectors.model}', v->>1, (v->>2)::real, decode(v->>3, 'base64')
from jsonb_array_elements($vectors$${body}$vectors$::jsonb) as v
where exists (select 1 from app.foods f where f.owner_id = '${CATALOGUE_ACCOUNT}' and f.id = v->>0)
on conflict (owner_id, food_id) do update
  set model = excluded.model, text_hash = excluded.text_hash, scale = excluded.scale, data = excluded.data
  where (app.food_search_vectors.model, app.food_search_vectors.text_hash, app.food_search_vectors.scale, app.food_search_vectors.data)
        is distinct from (excluded.model, excluded.text_hash, excluded.scale, excluded.data);
`;
  return { name, sql };
}

// ── rows: the same rows in the seed and the pack ────────────────────────────────────────────────

const portionId = (foodId: string, position: number) => uuidv5(CATALOGUE_ACCOUNT, `food_portion/${foodId}/${position}`);

export function foodRows(foods: readonly Revisioned[]) {
  const nutrientCols = (v: Nutrients) => Object.fromEntries(NUTRIENT_IDS.map((n) => [n, v[n] ?? null]));
  return {
    foods: foods.map((f) => ({
      owner_id: CATALOGUE_ACCOUNT,
      id: f.id,
      kind: f.kind,
      current_revision: f.revision,
      barcode: null,
      source_id: f.sourceId,
      source_ref: f.sourceRef,
      family_id: f.familyId,
      family_main: f.familyMain,
      replaced_by_id: f.replacedBy,
      catalog_rev: f.catalogRev,
      archived_at: f.retired ? f.createdAt : null,
      updated_at: null,
    })),
    food_revisions: foods.map((f) => ({
      owner_id: CATALOGUE_ACCOUNT,
      food_id: f.id,
      revision: f.revision,
      name: f.name,
      brand: null,
      basis_amount: f.basisAmount,
      basis_unit: f.basisUnit,
      yield_g: f.yieldG,
      servings: f.servings,
      catalog_rev: f.catalogRev,
      created_at: f.createdAt,
      source_note: f.sourceNote,
      ...nutrientCols(f.values),
    })),
    recipe_ingredients: foods.flatMap((f) =>
      f.ingredientRefs.map((i, position) => ({ owner_id: CATALOGUE_ACCOUNT, food_id: f.id, revision: f.revision, position, ingredient_food_id: i.foodId, ingredient_revision: i.revision, amount: i.amount })),
    ),
    food_portions: foods.flatMap((f) =>
      f.portions.map((p, position) => ({ owner_id: CATALOGUE_ACCOUNT, food_id: f.id, id: portionId(f.id, position), measure_id: p.measureId, label: p.label, basis_amount: p.basisAmount, position })),
    ),
    food_aliases: foods.flatMap((f) => f.aliases.map((a) => ({ owner_id: CATALOGUE_ACCOUNT, food_id: f.id, alias: a.alias, lang: a.lang }))),
  };
}

// ── the seed ────────────────────────────────────────────────────────────────────────────────────

type Col = [name: string, type: string];
const SEED_TABLES: { table: string; seed: string; key: string; cols: Col[] }[] = [
  {
    table: 'foods',
    seed: 'seed_foods',
    key: 'id',
    cols: [['id', 'text'], ['kind', 'text'], ['current_revision', 'integer'], ['source_id', 'text'], ['source_ref', 'text'], ['family_id', 'text'], ['family_main', 'boolean'], ['replaced_by_id', 'text'], ['catalog_rev', 'integer'], ['archived_at', 'timestamptz']],
  },
  {
    table: 'food_revisions',
    seed: 'seed_food_revisions',
    key: 'food_id',
    cols: [
      ['food_id', 'text'], ['revision', 'integer'], ['name', 'text'], ['brand', 'text'], ['basis_amount', 'double precision'], ['basis_unit', 'text'], ['yield_g', 'double precision'], ['servings', 'double precision'],
      ['catalog_rev', 'integer'], ['created_at', 'timestamptz'], ['source_note', 'text'], ...NUTRIENT_IDS.map((n): Col => [n, 'double precision']),
    ],
  },
  { table: 'recipe_ingredients', seed: 'seed_recipe_ingredients', key: 'food_id', cols: [['food_id', 'text'], ['revision', 'integer'], ['position', 'smallint'], ['ingredient_food_id', 'text'], ['ingredient_revision', 'integer'], ['amount', 'double precision']] },
  { table: 'food_portions', seed: 'seed_food_portions', key: 'food_id', cols: [['food_id', 'text'], ['id', 'uuid'], ['measure_id', 'text'], ['label', 'text'], ['basis_amount', 'double precision'], ['position', 'smallint']] },
  { table: 'food_aliases', seed: 'seed_food_aliases', key: 'food_id', cols: [['food_id', 'text'], ['alias', 'text'], ['lang', 'text']] },
];

export function seedSql(version: number, foods: readonly Revisioned[]): string {
  const rows = foodRows(foods) as Record<string, Record<string, unknown>[]>;
  const cat = `'${CATALOGUE_ACCOUNT}'`;
  const temp = SEED_TABLES.map(({ table, seed, cols }) => {
    // Rows as arrays in column order (half the size of objects); x->>i reads column i.
    const text = JSON.stringify(rows[table]!.map((r) => cols.map(([c]) => r[c] ?? null)));
    if (text.includes('$foods$')) throw new Error('food text contains the dollar-quote tag');
    const sel = cols.map(([c, t], i) => (t === 'text' ? `x->>${i} as "${c}"` : `(x->>${i})::${t} as "${c}"`)).join(', ');
    return `create temporary table ${seed} on commit drop as\n  select ${sel}\n  from jsonb_array_elements($foods$${text}$foods$::jsonb) x;`;
  }).join('\n');
  const q = (cols: readonly Col[]) => cols.map(([c]) => `"${c}"`).join(', ');
  const fCols = SEED_TABLES[0]!.cols.filter(([c]) => c !== 'id');
  const child = (i: number) => SEED_TABLES[i]!;
  return `-- GENERATED by scripts/foods/build.ts from data/foods. Do not edit.
-- Food catalogue release ${version} (lifestyle 2.5, ADR 0053): rows of app.foods and its children, owned
-- by the catalogue account. Revisions are immutable: a food whose release changed gets its current
-- revision inserted (a revision already stored is left as it is), its portions and aliases replaced,
-- and its row moved to that revision. A food that left the source is archived (a tombstone listed in
-- data/foods/retired.json also names its replacement). Safe to run any number of times. Run as the
-- migration owner (catalogue rows are not change-logged).
begin;
${temp}

create temporary table seed_changed on commit drop as
  select s.id from seed_foods s left join app.foods f on f.owner_id = ${cat} and f.id = s.id
  where f.id is null or f.catalog_rev is distinct from s.catalog_rev;

insert into app.catalog_releases (domain, rev) values ('foods', ${version}) on conflict do nothing;

insert into app.foods (owner_id, id, ${q(fCols)})
select ${cat}, s.id, ${fCols.map(([c]) => `s."${c}"`).join(', ')}
from seed_foods s join seed_changed c on c.id = s.id
on conflict (owner_id, id) do update
  set ${fCols.map(([c]) => `"${c}" = excluded."${c}"`).join(', ')};

insert into app.food_revisions (owner_id, ${q(child(1).cols)})
select ${cat}, ${child(1).cols.map(([c]) => `x."${c}"`).join(', ')} from seed_food_revisions x join seed_changed c on c.id = x.food_id
on conflict do nothing;

insert into app.recipe_ingredients (owner_id, ${q(child(2).cols)})
select ${cat}, ${child(2).cols.map(([c]) => `x."${c}"`).join(', ')} from seed_recipe_ingredients x join seed_changed c on c.id = x.food_id
on conflict do nothing;

delete from app.food_portions t using seed_changed c where t.owner_id = ${cat} and t.food_id = c.id;
insert into app.food_portions (owner_id, ${q(child(3).cols)})
select ${cat}, ${child(3).cols.map(([c]) => `x."${c}"`).join(', ')} from seed_food_portions x join seed_changed c on c.id = x.food_id;

delete from app.food_aliases t using seed_changed c where t.owner_id = ${cat} and t.food_id = c.id;
insert into app.food_aliases (owner_id, ${q(child(4).cols)})
select ${cat}, ${child(4).cols.map(([c]) => `x."${c}"`).join(', ')} from seed_food_aliases x join seed_changed c on c.id = x.food_id;

update app.foods f set archived_at = now(), catalog_rev = ${version}
  where f.owner_id = ${cat} and f.archived_at is null and not exists (select 1 from seed_foods s where s.id = f.id);
commit;
`;
}

// ── the food pack ───────────────────────────────────────────────────────────────────────────────

/** The pack's own tables: the catalogue's food tables (same layout as catalog.db) and its release. */
export const PACK_TABLES = ['foods', 'food_revisions', 'recipe_ingredients', 'food_portions', 'food_aliases', 'food_search_vectors'] as const;

/** Writes the food pack: a SQLite file with the food tables of catalog.db, filled, and its release. */
export function writePack(build: FoodBuild, path = PACK): void {
  mkdirSync(dirname(path), { recursive: true });
  if (existsSync(path)) rmSync(path);
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA page_size = 4096; PRAGMA journal_mode = OFF;');
    for (const s of CATALOG_DDL) {
      const m = /^CREATE (?:TABLE|INDEX) cat\.(\w+)/.exec(s);
      const table = m && (s.startsWith('CREATE TABLE') ? m[1] : /ON (\w+)/.exec(s)?.[1]);
      if (table && (PACK_TABLES as readonly string[]).includes(table)) db.exec(s.replace(/cat\./, ''));
    }
    db.exec('CREATE TABLE pack_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    db.exec('BEGIN');
    // A vector's bytes stay base64 text, as the catalogue deltas bring them (the API sends bytea as base64) and as the exercise vectors are kept: one form on the phone.
    const vectors = build.vectors ? vectorRows(build.vectors, build.foods) : [];
    const rows = { ...foodRows(build.foods), food_search_vectors: vectors } as Record<string, Record<string, unknown>[]>;
    for (const table of PACK_TABLES) {
      const list = rows[table] ?? [];
      if (!list.length) continue;
      const cols = Object.keys(list[0]!);
      const stmt = db.prepare(`INSERT INTO "${table}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`);
      for (const r of list) stmt.run(...cols.map((c) => (typeof r[c] === 'boolean' ? (r[c] ? 1 : 0) : (r[c] as string | number | null | Uint8Array))));
    }
    const meta = db.prepare('INSERT INTO pack_meta (key, value) VALUES (?, ?)');
    meta.run('domain', 'foods');
    meta.run('rev', String(build.version));
    meta.run('hash', build.packHash);
    meta.run('schema_hash', CATALOG_SCHEMA_HASH);
    db.exec('COMMIT');
    db.exec('VACUUM');
  } finally {
    db.close();
  }
}

// ── driver ──────────────────────────────────────────────────────────────────────────────────────

/** The release hash a pack file holds (null: no pack, or not a pack). */
export function packHash(path = PACK): string | null {
  if (!existsSync(path)) return null;
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return (db.prepare(`SELECT value FROM pack_meta WHERE key = 'hash'`).get() as { value: string } | undefined)?.value ?? null;
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export function staleFiles(build: FoodBuild): string[] {
  const stale = Object.entries(build.files)
    .filter(([path, text]) => !existsSync(path) || readFileSync(path, 'utf8') !== text)
    .map(([path]) => path);
  const generated = (f: string) => (SEED_FILE.test(f) || VECTOR_SEED_FILE.test(f)) && !(join(SEED_DIR, f) in build.files);
  for (const f of existsSync(SEED_DIR) ? readdirSync(SEED_DIR) : []) if (generated(f)) stale.push(join(SEED_DIR, f));
  if (packHash() !== build.packHash) stale.push(PACK);
  return stale;
}

function write(build: FoodBuild) {
  for (const f of readdirSync(SEED_DIR)) if ((SEED_FILE.test(f) || VECTOR_SEED_FILE.test(f)) && !(join(SEED_DIR, f) in build.files)) rmSync(join(SEED_DIR, f));
  for (const [path, text] of Object.entries(build.files)) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const mode = process.argv[2] ?? 'build';
  const build = buildFoods();
  if (mode === '--check') {
    const stale = staleFiles(build);
    if (stale.length) {
      console.error(`Food catalogue outputs are stale; run \`npm run foods:build\`:\n  ${stale.join('\n  ')}`);
      process.exit(1);
    }
    console.log(`Food catalogue v${build.version} (${build.foods.length} foods) is in sync.`);
  } else {
    write(build);
    if (packHash() !== build.packHash) writePack(build);
    console.log(`Food catalogue v${build.version}: ${build.foods.length} foods, hash ${build.hash}.`);
  }
}
