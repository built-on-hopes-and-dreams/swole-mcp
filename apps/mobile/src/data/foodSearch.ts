/**
 * Food search on the phone (lifestyle 2.5, layers 1 and 2): always the local catalogue made from the
 * food pack, never the server. Candidates come from the two FTS5 tables (word prefixes; letter trigrams for
 * spellings), plus the user's own foods; @swole/shared's rankFoods orders them with the user's history.
 * The acceptance scripts (scripts/foods/accept.ts) run this same function on a catalogue made from the pack.
 */
import { grouped } from '../lib/grouped';
import { inParts } from '../lib/whenIdle';
import {
  CATALOGUE_ACCOUNT,
  DIET,
  createTextIndex,
  rankFoods,
  titlesHash,
  trigramQuery,
  wordQuery,
  type FoodCandidate,
  type FoodSearches,
  type FoodUse,
  type RankedFood,
  type TextIndex,
} from '@swole/shared';
import { catalogRev } from './catalog';
import type { SqlDb } from './sqlite';

/** Candidates read from each FTS table before ranking. */
const CANDIDATES = 100;

interface CandidateRow {
  id: string;
  name: string;
  aliases: string | null;
  source_id: string;
  family_id: string | null;
  family_main: number;
}

const candidate = (r: CandidateRow): FoodCandidate => ({
  id: r.id,
  name: r.name,
  aliases: r.aliases ? r.aliases.split('\n') : [],
  sourceId: r.source_id,
  familyId: r.family_id,
  familyMain: !!r.family_main,
});

const DETAILS = (db: 'cat' | 'main') => `SELECT f.id AS id, r.name AS name, f.source_id AS source_id, f.family_id AS family_id, f.family_main AS family_main,
    (SELECT group_concat(a.alias, char(10)) FROM cat.food_aliases a WHERE a.owner_id = f.owner_id AND a.food_id = f.id) AS aliases
  FROM ${db}.foods f JOIN ${db}.food_revisions r ON r.owner_id = f.owner_id AND r.food_id = f.id AND r.revision = f.current_revision
  WHERE f.owner_id = ? AND f.archived_at IS NULL`;

/** The user's history per food, for ranking: days since each logged entry in the window. */
export function foodHistory(sql: SqlDb, owner: string, today: string): Map<string, FoodUse> {
  const rows = sql.getAllSync<{ food_id: string; ago: number }>(
    `SELECT food_id, CAST(julianday(?) - julianday(day) AS INTEGER) AS ago FROM main.food_entries
     WHERE owner_id = ? AND food_id IS NOT NULL AND day <= ? AND day > date(?, ?) ORDER BY day DESC`,
    today,
    owner,
    today,
    today,
    `-${DIET.frequentWindowDays} days`,
  );
  return new Map([...grouped(rows, (r) => r.food_id, (r) => r.ago)].map(([id, daysAgo]) => [id, { daysAgo }]));
}

let shipped: FoodSearches | undefined;
/** The searches written for the foods people eat, and the fitted weights (ADR 0118). Its shape is checked before a release (`foods:check`), not on every phone. */
export function foodSearches(): FoodSearches {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (shipped ??= require('../features/diet/food-searches.json') as FoodSearches);
}
interface Written {
  ids: string[];
  index: TextIndex;
}
const indexes = new WeakMap<FoodSearches['rows'], Written>();
function writtenIndex({ rows }: FoodSearches): Written {
  let w = indexes.get(rows);
  if (!w) {
    const ids = Object.keys(rows);
    indexes.set(rows, (w = { ids, index: createTextIndex(ids.map((id) => rows[id]!.names)) }));
  }
  return w;
}
/** Reads the written searches in before anyone types, in parts, so the first letter doesn't wait for all of them. */
export const readyFoodSearch = (): (() => void) => inParts((ms) => writtenIndex(foodSearches()).index.grow(ms));

/** The catalogue's foods already read, for one catalogue file and food release: the next letter asks for mostly the same ones. */
const read = new WeakMap<SqlDb, { rev: number; rows: FoodSearches['rows']; foods: Map<string, FoodCandidate | null> }>();
function catalogueFoods(sql: SqlDb, ids: ReadonlySet<string>, rows: FoodSearches['rows']): FoodCandidate[] {
  const rev = catalogRev(sql, 'foods');
  let kept = read.get(sql);
  if (!kept || kept.rev !== rev || kept.rows !== rows) read.set(sql, (kept = { rev, rows, foods: new Map() }));
  const { foods } = kept;
  const missing = [...ids].filter((id) => !foods.has(id));
  if (missing.length) {
    for (const id of missing) foods.set(id, null);
    for (const r of sql.getAllSync<CandidateRow>(`${DETAILS('cat')} AND f.id IN (SELECT value FROM json_each(?))`, CATALOGUE_ACCOUNT, JSON.stringify(missing))) {
      const c = candidate(r);
      const row = rows[c.id];
      // Written for another name than it has now: they no longer speak for it.
      foods.set(c.id, row && row.of === titlesHash({ name: c.name, aliases: [] }) ? { ...c, aliases: [...c.aliases, ...row.names], use: row.use } : c);
    }
  }
  return [...ids].flatMap((id) => foods.get(id) ?? []);
}

/** Candidates taken from the written searches, the most alike first. */
const WRITTEN = 60;

/**
 * Search the catalogue and the user's own foods; `order`: the region's source order. `meaning`: the foods closest to the query
 * by meaning with their cosine (foodMeaning.ts), once the phone's model has answered.
 */
export function searchFoods(
  sql: SqlDb,
  owner: string,
  query: string,
  o: { history?: ReadonlyMap<string, FoodUse>; order?: readonly string[]; limit?: number; meaning?: ReadonlyMap<string, number> } = {},
  searches: FoodSearches = foodSearches(),
): RankedFood[] {
  const { rows, weights } = searches;
  // The user's own foods are few: every one is compared.
  const own = sql.getAllSync<CandidateRow>(DETAILS('main'), owner).map((r) => ({ ...candidate(r), mine: true }));
  const ids = new Set<string>([...(o.meaning?.keys() ?? []), ...(o.history?.keys() ?? [])]);
  const rank = () => rankFoods(query, [...catalogueFoods(sql, ids, rows), ...own], weights, o);
  const add = (table: 'food_search' | 'food_trigram', order: string, match: string) => {
    for (const r of sql.getAllSync<{ food_id: string }>(`SELECT food_id FROM cat.${table} WHERE ${table} MATCH ? ORDER BY ${order} LIMIT ${CANDIDATES}`, match)) ids.add(r.food_id);
  };
  const { ids: known, index } = writtenIndex(searches);
  const like = [...index.find(query, weights)].sort((a, b) => Number(b[1].whole) - Number(a[1].whole) || b[1].match - a[1].match).slice(0, WRITTEN);
  for (const [at] of like) ids.add(known[at]!);
  // One or two letters are half the table: the foods people eat stand for it until there is a third.
  const words = like.length === WRITTEN && query.trim().length < 3 ? null : wordQuery(query);
  if (words) add('food_search', 'bm25(food_search, 0, 10, 6)', words);
  const found = rank();
  // Letters are for what no food has in whole words: a slip, a spelling of its own, words run together.
  const tri = found.some((f) => f.whole) ? null : trigramQuery(query);
  if (!tri) return found;
  add('food_trigram', 'rank', tri);
  return rank();
}
