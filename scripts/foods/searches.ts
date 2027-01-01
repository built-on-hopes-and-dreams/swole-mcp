// What people type for the common foods, written ahead of time by a large language model (ADR 0118), and the ranking's weights.
// The main food of every family, the Indian dishes and the supplements must have theirs (`check`); of the other tables' foods the
// model picked the ones people eat and log, and the rest go by their own names.
//   npm run foods:searches -- todo /tmp/todo.json     common foods with no searches yet, or renamed since, and the brief
//   npm run foods:searches -- add /tmp/answers.json   packs {"<id>": {"names": [...], "use": 1..5}}, fits the weights on
//                                                     data/foods/golden.json and reports on data/foods/searches-test.json
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CATALOGUE_ACCOUNT, foodSearchesSchema, textWords, titlesHash, type FoodSearches, type FoodWeights, type LibrarySearches } from '@swole/shared';
import { searchFoods } from '../../apps/mobile/src/data/foodSearch.ts';
import type { SqlDb } from '../../apps/mobile/src/data/sqlite.ts';
import { catalogueFromPack } from './accept.ts';
import { SEARCHES as EXERCISE_SEARCHES, leastOf, slip } from '../catalog/searches.ts';
import { PACK } from './build.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FOOD_SEARCHES = join(root, 'apps/mobile/src/features/diet/food-searches.json');
const OWNER = '00000000-0000-4000-8000-000000000001';
const json = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;

const BRIEF = `For every food write how people would search for THAT food when logging a meal: "names": 0 to 8 short lowercase phrases, the everyday
name when the table's own is formal, what is said in the kitchen or the gym, in British, American and Indian English and common Hindi and regional
words in Latin letters. Leave out its own name and its aliases, and any phrase that means another food more often. "use": 1 to 5,
how commonly people eat it. For a food of 5, up to 6 misspellings of its everyday name that really happen often as well. Answer as JSON: {"<id>": {"names": [], "use": n}}.`;

interface Common {
  /** Foods of one family are the same food. */
  family?: string | null;
  id: string;
  name: string;
}
const allFoods = (sql: SqlDb, only = ''): Common[] =>
  sql.getAllSync<Common>(
    `SELECT f.id AS id, r.name AS name, f.family_id AS family FROM cat.foods f JOIN cat.food_revisions r ON r.owner_id = f.owner_id AND r.food_id = f.id AND r.revision = f.current_revision
     WHERE f.owner_id = ? AND f.archived_at IS NULL AND f.replaced_by_id IS NULL ${only} ORDER BY f.id`,
    CATALOGUE_ACCOUNT,
  );
export const commonFoods = (sql: SqlDb): Common[] => allFoods(sql, "AND (f.family_main = 1 OR f.source_id IN ('indian_set', 'supplements'))");
const hash = (name: string) => titlesHash({ name, aliases: [] });
export const staleFoods = (s: FoodSearches, foods: readonly Common[]): Common[] => foods.filter((f) => s.rows[f.id]?.of !== hash(f.name));

interface Labelled {
  q: string;
  ok: string[];
  kind: string;
}
export const foodSet = (set: 'fit' | 'test'): Labelled[] =>
  set === 'fit'
    ? json<{ queries: { q: string; expect: string[] }[] }>(join(root, 'data/foods/golden.json')).queries.map((g) => ({ q: g.q, ok: g.expect, kind: 'golden' }))
    : json<Labelled[]>(join(root, 'data/foods/searches-test.json'));
export function measureFoods(sql: SqlDb, s: FoodSearches, set: readonly Labelled[]): { first: number; top3: number; of: number; listed: number; kinds: Record<string, string>; missed: string[] } {
  const kinds: Record<string, [number, number, number]> = {};
  const sizes: number[] = [];
  const missed: string[] = [];
  const family = new Map(allFoods(sql).map((f) => [f.id, f.family ?? f.id]));
  for (const x of set) {
    const right = new Set(x.ok.map((id) => family.get(id)));
    const ok = (id: string) => right.has(family.get(id));
    const got = searchFoods(sql, OWNER, x.q, {}, s).map((r) => r.id);
    const k = (kinds[x.kind] ??= [0, 0, 0]);
    k[2]++;
    if (got[0] && ok(got[0])) k[0]++;
    if (got.slice(0, 3).some(ok)) k[1]++;
    else missed.push(x.q);
    sizes.push(got.length);
  }
  const sum = (i: 0 | 1) => Object.values(kinds).reduce((n, k) => n + k[i], 0);
  return { first: sum(0), top3: sum(1), of: set.length, listed: sizes.sort((a, b) => a - b)[sizes.length >> 1]!, kinds: Object.fromEntries(Object.entries(kinds).map(([k, v]) => [k, `${v[0]}/${v[1]} of ${v[2]}`])), missed };
}

const TRY = { typed: [0.6, 0.7, 0.8, 0.9], name: [0, 0.02, 0.05, 0.1], use: [0, 0.05, 0.1, 0.2, 0.3], source: [0, 0.02, 0.05, 0.1] };
/**
 * One weight at a time, twice round: what puts an expected food first, and among the first three, most often, typed right and with
 * slips. `near` is the exercises' (their searches say what belongs further down a list); `least` comes from slips alone.
 */
function fit(sql: SqlDb, rows: FoodSearches['rows']): FoodWeights {
  const golden = foodSet('fit');
  const set = [...golden, ...golden.filter((x) => x.q.length > 4).filter((_, i) => i % 3 === 0).map((x, i) => ({ ...x, q: slip(x.q, i) }))];
  const names = new Map(commonFoods(sql).map((f) => [f.id, f.name]));
  const common = Object.entries(rows).filter(([, r]) => r.use >= 4).map(([id, r], i) => [names.get(id) ?? r.names[0]!, ...r.names][i % (r.names.length + 1)]!).filter((_, i) => i % 3 === 0);
  const whole = (w: Omit<FoodWeights, 'least'>): FoodWeights => ({ ...w, least: leastOf(common, w) });
  let w = whole({ typed: 0.7, name: 0.05, use: 0.1, source: 0.05, near: json<LibrarySearches>(EXERCISE_SEARCHES).weights.near });
  let best = -1;
  for (let round = 0; round < 2; round++)
    for (const key of Object.keys(TRY) as (keyof typeof TRY)[])
      for (const v of TRY[key]) {
        const tried = whole({ ...w, [key]: v });
        const m = measureFoods(sql, { rows, weights: tried }, set);
        if (m.first + m.top3 > best) [best, w] = [m.first + m.top3, tried];
      }
  return w;
}

const write = (s: FoodSearches) =>
  writeFileSync(FOOD_SEARCHES, `{\n"weights": ${JSON.stringify(s.weights)},\n"rows": {\n${Object.entries(s.rows).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n}\n}\n`);

function main(command: string | undefined, path: string | undefined): void {
  const sql = catalogueFromPack(PACK);
  const foods = commonFoods(sql);
  const now = (): FoodSearches => foodSearchesSchema.parse(json(FOOD_SEARCHES));
  if (command === 'todo' && path) {
    const todo = staleFoods(now(), foods);
    writeFileSync(path, JSON.stringify({ brief: BRIEF, foods: todo }, null, 1));
    console.log(`${todo.length} foods to write searches for, in ${path}`);
  } else if (command === 'add' && path) {
    const answers = json<Record<string, { names: string[]; use: number }>>(path);
    const old = now().rows;
    const rows: FoodSearches['rows'] = {};
    for (const f of allFoods(sql)) {
      const a = answers[f.id];
      const own = textWords(f.name).join(' ');
      if (a) rows[f.id] = { of: hash(f.name), names: [...new Set(a.names.map((n) => textWords(n).join(' ')))].filter((n) => n && n !== own), use: a.use };
      else if (old[f.id]) rows[f.id] = old[f.id]!;
    }
    const made = foodSearchesSchema.parse({ rows, weights: fit(sql, rows) });
    write(made);
    for (const set of ['fit', 'test'] as const) {
      const { missed, ...r } = measureFoods(sql, made, foodSet(set));
      console.log(set, JSON.stringify(r), `${missed.length} missed`);
    }
    console.log('weights', JSON.stringify(made.weights));
  } else if (command === 'check') {
    const stale = staleFoods(now(), foods);
    if (stale.length) throw new Error(`${stale.length} common foods have no searches written for them, or were renamed since (npm run foods:searches -- todo): ${stale.slice(0, 8).map((f) => f.id).join(', ')}`);
    console.log(`searches written for all ${foods.length} common foods`);
  } else throw new Error('foods:searches -- todo <file> | add <file> | check');
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv[2], process.argv[3]);
