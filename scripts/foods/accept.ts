// Acceptance scripts of the food catalogue (lifestyle 2.15, D-3, 2.5), run on the food pack through the
// phone's own code (apps/mobile/src/data: the catalogue made from the pack, then searchFoods):
//   1. the 350-food list: each Indian dish found by its name and by its first alias in the top 3, and
//      carrying energy, protein, fat, carbohydrate and fibre (D-3 "Met when", first two parts)
//   2. the food golden set (data/foods/golden.json): top-3 hit rate, the measure the blend is tuned on
//   3. a comparison of 50 dishes with CoFID 2021's published values for the same dishes, energy and
//      protein within ±15 %. This is not D-3's third part, which asks for analysed values (IFCT 2017):
//      CoFID's South Asian dishes are mostly recipe-calculated by its authors; the IFCT check waits on
//      the owner's licence ask (O-1) and is reported as not done.
// Run: npm run foods:accept   (after npm run foods:build, which writes the pack). Exits 1 when 1 or 2 fail.
// npm run foods:accept -- --tune <golden-vectors.json> tunes the meaning blend instead (tuneMeaning).
import { existsSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATALOGUE_ACCOUNT } from '@swole/shared';
import { prepareCatalogSync } from '../../apps/mobile/src/data/catalog.ts';
import { catalogueMeaningIndex } from '../../apps/mobile/src/data/foodMeaning.ts';
import { searchFoods } from '../../apps/mobile/src/data/foodSearch.ts';
import { prepareUserDb } from '../../apps/mobile/src/data/schema.ts';
import type { SqlDb, SqlValue } from '../../apps/mobile/src/data/sqlite.ts';
import { DISHES } from '../../data/foods/indian/dishes.ts';
import { PACK, foodIdOf } from './build.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const GOLDEN = join(root, 'data/foods/golden.json');

/** The golden set's bar: share of queries with an expected food in the top 3. */
export const GOLDEN_TARGET = 0.9;
/** D-3's tolerance on energy and protein. */
const TOLERANCE = 0.15;

/** Our dish → the CoFID 2021 row for the same dish (comparison 3). */
export const COFID_PAIRS: Record<string, string> = {
  'dal-tadka': 'cofid:15-779', 'toor-dal': 'cofid:15-780', 'masoor-dal': 'cofid:15-764', 'moong-dal': 'cofid:15-132', 'chana-dal': 'cofid:15-641',
  'urad-dal': 'cofid:12-468', 'panchmel-dal': 'cofid:13-484', 'moong-masoor-dal': 'cofid:15-757', sambar: 'cofid:12-467', 'dal-dhokli': 'cofid:15-511',
  rajma: 'cofid:15-146', chole: 'cofid:15-108', lobia: 'cofid:15-738', 'aloo-gobi': 'cofid:15-741', 'aloo-matar': 'cofid:15-776',
  'bhindi-masala': 'cofid:15-627', 'karela-fry': 'cofid:15-026', 'mix-veg-dry': 'cofid:15-699', 'aloo-palak': 'cofid:15-695', 'palak-saag': 'cofid:15-629',
  'sarson-ka-saag': 'cofid:15-682', 'patta-gobi': 'cofid:15-671', 'cabbage-matar': 'cofid:15-673', 'mushroom-dry': 'cofid:15-681', 'gobi-masala': 'cofid:15-678',
  'aloo-baingan': 'cofid:15-669', 'egg-curry': 'cofid:15-754', 'dum-aloo': 'cofid:15-783', 'kofta-lauki': 'cofid:15-774', 'tawa-paratha': 'cofid:11-1104',
  'mooli-paratha': 'cofid:11-912', puri: 'cofid:11-911', 'naan-home': 'cofid:11-973', 'jeera-rice-home': 'cofid:11-968', 'veg-pulao-home': 'cofid:12-472',
  'gulab-jamun-home': 'cofid:11-1081', 'sweet-lassi': 'cofid:12-373', 'samosa-home': 'cnf:6751', 'onion-pakora': 'cofid:15-828', 'aloo-pakora': 'cofid:15-831',
  'boondi-raita': 'cofid:12-595', 'chana-palak': 'cofid:15-743', 'chicken-korma-home': 'cofid:19-565', 'chicken-biryani-restaurant': 'cofid:19-454', 'mutton-biryani-home': 'cofid:19-591',
  'kulfi-home': 'cofid:12-606', roti: 'cofid:11-459', 'ghee-roti': 'cofid:11-987', 'chicken-tikka-masala-restaurant': 'cofid:19-296', 'aloo-jeera': 'cofid:15-693',
};

function catalogueFromPack(pack: string): SqlDb {
  const db = new DatabaseSync(':memory:');
  const sql: SqlDb = {
    execSync: (s) => db.exec(s),
    runSync: (s, ...p: SqlValue[]) => {
      const r = db.prepare(s).run(...p);
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    getFirstSync: <T>(s: string, ...p: SqlValue[]) => (db.prepare(s).get(...p) ?? null) as T | null,
    getAllSync: <T>(s: string, ...p: SqlValue[]) => db.prepare(s).all(...p) as T[],
  };
  sql.execSync(`ATTACH DATABASE ':memory:' AS cat`);
  prepareUserDb(sql);
  prepareCatalogSync(sql, () => [], [{ path: pack, domain: 'foods' }]);
  return sql;
}

const OWNER = '00000000-0000-4000-8000-000000000001';
const FIVE = ['energy_j', 'protein_g', 'fat_g', 'carbohydrate_g', 'fibre_g'] as const;

export function runAcceptance(log: (s: string) => void = console.log, pack = PACK): { listOk: boolean; goldenRate: number; cofidWithin: number } {
  if (!existsSync(pack)) throw new Error('no food pack: run `npm run foods:build` first');
  const sql = catalogueFromPack(pack);
  const times: number[] = [];
  const top = (q: string, n = 3) => {
    const t = performance.now();
    const r = searchFoods(sql, OWNER, q, { limit: n }).map((x) => x.id);
    times.push(performance.now() - t);
    return r;
  };
  const exists = (id: string) => !!sql.getFirstSync('SELECT 1 FROM cat.foods WHERE owner_id = ? AND id = ?', CATALOGUE_ACCOUNT, id);

  // 1. the 350-food list
  const misses: string[] = [];
  const incomplete: string[] = [];
  for (const d of DISHES) {
    const id = `f-in-${d.slug}`;
    const alias = d.aliases.find((a) => !/[\u0900-\u097f]/.test(a));
    for (const q of [d.name, ...(alias ? [alias] : [])]) if (!top(q).includes(id)) misses.push(`${q} → ${top(q).join(', ')} (want ${id})`);
    const rev = sql.getFirstSync<Record<string, number | null>>(
      `SELECT ${FIVE.join(', ')} FROM cat.food_revisions r JOIN cat.foods f ON f.owner_id = r.owner_id AND f.id = r.food_id AND f.current_revision = r.revision WHERE f.id = ?`,
      id,
    );
    if (!rev || FIVE.some((n) => rev[n] == null)) incomplete.push(id);
  }
  const queries = DISHES.length + DISHES.filter((d) => d.aliases.some((a) => !/[\u0900-\u097f]/.test(a))).length;
  log(`350-food list: ${DISHES.length} dishes, ${queries - misses.length}/${queries} queries with the dish in the top 3; ${DISHES.length - incomplete.length}/${DISHES.length} with the five nutrients.`);
  for (const m of misses) log(`  miss: ${m}`);
  for (const m of incomplete) log(`  incomplete: ${m}`);

  // 2. the golden set
  const golden = (JSON.parse(readFileSync(GOLDEN, 'utf8')) as { queries: { q: string; expect: string[] }[] }).queries;
  const unknown = golden.flatMap((g) => g.expect.filter((id) => !exists(id)).map((id) => `${g.q}: ${id}`));
  if (unknown.length) throw new Error(`golden.json names foods that are not in the catalogue:\n  ${unknown.join('\n  ')}`);
  const goldenMisses = golden.filter((g) => !top(g.q).some((id) => g.expect.includes(id)));
  const goldenRate = 1 - goldenMisses.length / golden.length;
  log(`Golden set: ${golden.length - goldenMisses.length}/${golden.length} queries with an expected food in the top 3 (${(goldenRate * 100).toFixed(1)} %, target ${GOLDEN_TARGET * 100} %).`);
  for (const g of goldenMisses) log(`  miss: ${g.q} → ${top(g.q).join(', ')} (want ${g.expect.join(' or ')})`);

  // 3. CoFID comparison
  const value = (id: string) =>
    sql.getFirstSync<{ energy_j: number | null; protein_g: number | null }>(
      'SELECT r.energy_j, r.protein_g FROM cat.food_revisions r JOIN cat.foods f ON f.owner_id = r.owner_id AND f.id = r.food_id AND f.current_revision = r.revision WHERE f.id = ?',
      id,
    );
  let within = 0;
  const off: string[] = [];
  for (const [slug, row] of Object.entries(COFID_PAIRS)) {
    const ours = value(`f-in-${slug}`);
    const ref = value(foodIdOf(row)!);
    if (!ours || !ref || ours.energy_j == null || ref.energy_j == null || ours.protein_g == null || ref.protein_g == null) throw new Error(`comparison ${slug} ↔ ${row}: a value is missing`);
    const de = ours.energy_j / ref.energy_j - 1;
    const dp = ref.protein_g === 0 ? 0 : ours.protein_g / ref.protein_g - 1;
    if (Math.abs(de) <= TOLERANCE && Math.abs(dp) <= TOLERANCE) within++;
    else off.push(`${slug} vs ${row}: energy ${(de * 100).toFixed(0)} %, protein ${(dp * 100).toFixed(0)} %`);
  }
  log(`CoFID comparison: ${within}/${Object.keys(COFID_PAIRS).length} dishes within ±15 % on energy and protein (not D-3's IFCT check, which is the owner's to arrange).`);
  for (const o of off) log(`  outside: ${o}`);

  times.sort((a, b) => a - b);
  log(`[perf] food search on the pack (node:sqlite): median ${times[Math.floor(times.length / 2)]!.toFixed(1)} ms, p95 ${times[Math.floor(times.length * 0.95)]!.toFixed(1)} ms over ${times.length} searches.`);
  return { listOk: misses.length === 0 && incomplete.length === 0, goldenRate, cofidWithin: within };
}

/** The blends the tuning tries (lifestyle 2.5: the meaning blend is tuned on the golden set): score per unit of cosine, and the floor. */
export const TUNE_GRID = { weights: [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4], floors: [0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5] } as const;

/**
 * Tunes FOOD_MEANING on the golden set: every query searched with its vector (embedded by
 * scripts/catalog/embed.py from `npm run foods:embed -- queries`) and the pack's food vectors, for each
 * blend in TUNE_GRID; logs the top-3 rate of each and returns the best (ties: the lower weight, then
 * the higher floor, so words keep the lead). Set FOOD_MEANING to it by hand.
 */
export function tuneMeaning(queryVectors: { model: string; rows: Record<string, number[]> }, log: (s: string) => void = console.log, pack = PACK, goldenFile = GOLDEN): { weight: number; floor: number; rate: number } {
  if (!existsSync(pack)) throw new Error('no food pack: run `npm run foods:build` first');
  const sql = catalogueFromPack(pack);
  const index = catalogueMeaningIndex(sql, 0, queryVectors.model);
  if (index.size === 0) throw new Error(`the pack has no food vectors of ${queryVectors.model}: run npm run foods:embed and npm run foods:build first`);
  const golden = (JSON.parse(readFileSync(goldenFile, 'utf8')) as { queries: { q: string; expect: string[] }[] }).queries;
  const missing = golden.filter((g) => !queryVectors.rows[g.q]).map((g) => g.q);
  if (missing.length) throw new Error(`no vector for ${missing.length} golden queries (embed them again): ${missing.slice(0, 5).join(', ')}`);
  let best = { weight: 0, floor: 0, rate: -1 };
  for (const floor of [...TUNE_GRID.floors].reverse())
    for (const weight of TUNE_GRID.weights) {
      const hits = golden.filter((g) => {
        const meaning = index.nearest(queryVectors.rows[g.q]!, floor);
        return searchFoods(sql, OWNER, g.q, { limit: 3, meaning, blend: { weight, floor } }).some((r) => g.expect.includes(r.id));
      }).length;
      const rate = hits / golden.length;
      log(`weight ${weight}, floor ${floor}: ${hits}/${golden.length} (${(rate * 100).toFixed(1)} %)`);
      if (rate > best.rate || (rate === best.rate && weight < best.weight)) best = { weight, floor, rate };
    }
  log(`best: weight ${best.weight}, floor ${best.floor} (${(best.rate * 100).toFixed(1)} %): set FOOD_MEANING in packages/shared/src/diet/search.ts`);
  return best;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const tune = process.argv.indexOf('--tune');
  if (tune >= 0) {
    const file = process.argv[tune + 1];
    if (!file) throw new Error('usage: accept.ts --tune <golden-vectors.json>');
    tuneMeaning(JSON.parse(readFileSync(file, 'utf8')) as { model: string; rows: Record<string, number[]> });
  } else {
    const r = runAcceptance();
    if (!r.listOk || r.goldenRate < GOLDEN_TARGET) process.exit(1);
  }
}
