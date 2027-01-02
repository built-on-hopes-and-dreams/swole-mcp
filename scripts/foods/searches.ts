// What people type for the common foods, and what those foods are, written ahead of time by a large language model (ADR 0118).
// The main food of every family, the Indian dishes and the supplements must have theirs (`check`); of the other tables' foods the
// model picked the ones people eat and log, and the rest go by their own names.
//   npm run foods:searches -- todo /tmp/todo.json     common foods with no searches yet, or renamed since, and the brief
//   npm run foods:searches -- add /tmp/answers.json   packs {"<id>": {"names": [...], "use": 1..5, "has": ["<trait>", ...]}}
// After more than a few: scripts/search/train.py, then npm run search:fit.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CATALOGUE_ACCOUNT, foodSearchesSchema, textWords, titlesHash, type FoodSearches } from '@swole/shared';
import type { SqlDb } from '../../apps/mobile/src/data/sqlite.ts';
import { catalogueFromPack } from './accept.ts';
import { addJudged, checkReader, packedFor, type Judged } from '../search/judged.ts';
import { PACK } from './build.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FOOD_SEARCHES = join(root, 'apps/mobile/src/features/diet/food-searches.json');
const json = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;

const BRIEF = `For every food write how people would search for THAT food when logging a meal: "names": 0 to 8 short lowercase phrases, the everyday
name when the table's own is formal, what is said in the kitchen or the gym, in British, American and Indian English and common Hindi and regional
words in Latin letters. Leave out its own name and its aliases, and any phrase that means another food more often. "use": 1 to 5,
how commonly people eat it. For a food of 5, up to 6 misspellings of its everyday name that really happen often as well. "has": every trait of "traits" that is true of it as it is
eaten. Answer as JSON: {"<id>": {"names": [], "use": n, "has": []}}.`;

interface Common {
  id: string;
  name: string;
}
const allFoods = (sql: SqlDb, only = ''): Common[] =>
  sql.getAllSync<Common>(
    `SELECT f.id AS id, r.name AS name FROM cat.foods f JOIN cat.food_revisions r ON r.owner_id = f.owner_id AND r.food_id = f.id AND r.revision = f.current_revision
     WHERE f.owner_id = ? AND f.archived_at IS NULL AND f.replaced_by_id IS NULL ${only} ORDER BY f.id`,
    CATALOGUE_ACCOUNT,
  );
export const commonFoods = (sql: SqlDb): Common[] => allFoods(sql, "AND (f.family_main = 1 OR f.source_id IN ('indian_set', 'supplements'))");
const hash = (name: string) => titlesHash({ name, aliases: [] });
export const staleFoods = (s: FoodSearches, foods: readonly Common[]): Common[] => foods.filter((f) => s.rows[f.id]?.of !== hash(f.name));

const write = (s: FoodSearches) =>
  writeFileSync(FOOD_SEARCHES, `{\n"weights": ${JSON.stringify(s.weights)},\n"rows": {\n${Object.entries(s.rows).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n}\n}\n`);

function main(command: string | undefined, path: string | undefined): void {
  const sql = catalogueFromPack(PACK);
  const foods = commonFoods(sql);
  const now = (): FoodSearches => foodSearchesSchema.parse(json(FOOD_SEARCHES));
  if (command === 'todo' && path) {
    const todo = staleFoods(now(), foods);
    writeFileSync(path, JSON.stringify({ brief: BRIEF, traits: packedFor('foods').traits, foods: todo }, null, 1));
    console.log(`${todo.length} foods to write searches for, in ${path}`);
  } else if (command === 'add' && path) {
    const answers = json<Record<string, { names: string[]; use: number } & Judged>>(path);
    const old = now();
    const all = allFoods(sql);
    const has = addJudged('foods', answers, all.map((f) => f.id));
    const rows: FoodSearches['rows'] = {};
    for (const f of all) {
      const a = answers[f.id];
      const own = textWords(f.name).join(' ');
      if (a) rows[f.id] = { of: hash(f.name), names: [...new Set(a.names.map((n) => textWords(n).join(' ')))].filter((n) => n && n !== own), use: a.use, has: has(f.id) };
      else if (old.rows[f.id]) rows[f.id] = { ...old.rows[f.id]!, has: has(f.id) };
    }
    write(foodSearchesSchema.parse({ weights: old.weights, rows }));
    // Training reads the names these foods go by.
    writeFileSync(join(root, 'data/search/foods/names.json'), `{\n${all.filter((f) => rows[f.id]).map((f) => `${JSON.stringify(f.id)}: ${JSON.stringify(f.name)}`).join(',\n')}\n}\n`);
    console.log(`written for ${Object.keys(rows).length} foods; npm run search:fit -- report says how search does now`);
  } else if (command === 'check') {
    const stale = staleFoods(now(), foods);
    if (stale.length) throw new Error(`${stale.length} common foods have no searches written for them, or were renamed since (npm run foods:searches -- todo): ${stale.slice(0, 8).map((f) => f.id).join(', ')}`);
    checkReader('foods', now().rows);
    console.log(`searches written for all ${foods.length} common foods`);
  } else throw new Error('foods:searches -- todo <file> | add <file> | check');
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv[2], process.argv[3]);
