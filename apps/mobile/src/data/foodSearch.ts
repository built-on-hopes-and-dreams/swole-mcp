/**
 * Food search on the phone (lifestyle 2.5): always the local catalogue made from the
 * food pack, never the server. Candidates come from the two FTS5 tables (word prefixes; letter trigrams for
 * spellings), from what was written and judged for the foods people eat, and the user's own; @swole/shared's rankFoods orders them.
 * The acceptance scripts (scripts/foods/accept.ts) run this same function on a catalogue made from the pack.
 */
import { grouped } from '../lib/grouped';
import { inParts } from '../lib/whenIdle';
import {
  CATALOGUE_ACCOUNT,
  DIET,
  TraitTable,
  createSearchReader,
  createTextIndex,
  rankFoods,
  readAsked,
  taken,
  titlesHash,
  trigramQuery,
  unpackTraits,
  weighFoods,
  wordQuery,
  type Asked,
  type FoodCandidate,
  type FoodSearches,
  type FoodUse,
  type RankedFood,
  type SearchReader,
  type SearchReaderModel,
  type TextIndex,
  type WeighedFood,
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
let reader: SearchReader | undefined;
/** Reads what a food search means; it learned from searches for food (`food-reader.json`, scripts/search/train.py). */
// eslint-disable-next-line @typescript-eslint/no-require-imports
export const foodReader = (): SearchReader => (reader ??= createSearchReader(require('../features/diet/food-reader.json') as SearchReaderModel));

interface Written {
  ids: string[];
  at: ReadonlyMap<string, number>;
  index: TextIndex;
  /** What each of these foods was judged to be. */
  traits: TraitTable;
}
const indexes = new WeakMap<FoodSearches['rows'], Written>();
function writtenIndex({ rows }: FoodSearches): Written {
  let w = indexes.get(rows);
  if (!w) {
    const ids = Object.keys(rows);
    const has = (i: number) => unpackTraits(rows[ids[i]!]!.has).map((t) => [t, 1] as const);
    indexes.set(rows, (w = { ids, at: new Map(ids.map((id, i) => [id, i])), index: createTextIndex(ids.map((id) => rows[id]!.names)), traits: new TraitTable(ids.length, has) }));
  }
  return w;
}
/** Reads what was written and learned in before anyone types, in parts, so the first letter doesn't wait for all of them. */
export const readyFoodSearch = (sql: SqlDb, owner: string): (() => void) => {
  let names: string[] | undefined;
  return inParts((ms) => {
    // The reader in a part of its own, then the user's own foods, a name at a time.
    if (!reader) foodReader();
    else if (!names) names = ownFoods(sql, owner).map((f) => f.name);
    else if (names.length) for (const until = performance.now() + ms; names.length && performance.now() < until; ) taken(reader, names.pop()!);
    else return writtenIndex(foodSearches()).index.grow(ms);
    return false;
  });
};

/** The catalogue's foods already read, for one catalogue file and food release: the next letter asks for mostly the same ones. */
const KEPT = 3000;
const read = new WeakMap<SqlDb, { rev: number; rows: FoodSearches['rows']; foods: Map<string, FoodCandidate | null> }>();
function catalogueFoods(sql: SqlDb, ids: ReadonlySet<string>, rows: FoodSearches['rows']): FoodCandidate[] {
  const rev = catalogRev(sql, 'foods');
  let kept = read.get(sql);
  if (!kept || kept.rev !== rev || kept.rows !== rows) read.set(sql, (kept = { rev, rows, foods: new Map() }));
  const { foods } = kept;
  // A long evening of searching doesn't keep them all.
  if (foods.size > KEPT) foods.clear();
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

/** The user's own foods, each kept while its name is: the next letter asks for the same ones. */
const own = new WeakMap<SqlDb, Map<string, FoodCandidate>>();
function ownFoods(sql: SqlDb, owner: string): FoodCandidate[] {
  const before = own.get(sql);
  const now = new Map<string, FoodCandidate>();
  for (const r of sql.getAllSync<CandidateRow>(DETAILS('main'), owner)) {
    const kept = before?.get(r.id);
    now.set(r.id, kept?.name === r.name && kept.aliases.join('\n') === (r.aliases ?? '') ? kept : { ...candidate(r), mine: true, use: 5 });
  }
  own.set(sql, now);
  return [...now.values()];
}

/** Candidates taken by what was written for the foods people eat, and by what those foods are, the best first. */
const WRITTEN = 60;
/** The places of the `n` highest of `scores`, all above 0. */
const topOf = (scores: Float32Array, n: number): number[] => [...scores.keys()].filter((i) => scores[i]! > 0).sort((a, b) => scores[b]! - scores[a]!).slice(0, n);

/** Everything a search is ranked on, before the weights that can be fitted on it (scripts/search/fit.ts). */
export function weighFoodSearch(
  sql: SqlDb,
  owner: string,
  query: string,
  o: { history?: ReadonlyMap<string, FoodUse>; order?: readonly string[] } = {},
  searches: FoodSearches = foodSearches(),
  r: SearchReader = foodReader(),
): { asked: Asked; weighed: WeighedFood[] } {
  const { rows, weights } = searches;
  const order = o.order ?? DIET.familyOrderIndia;
  const asked = readAsked(r, query);
  if (!asked.words.length) return { asked, weighed: [] };
  const { ids: known, at, index, traits } = writtenIndex(searches);
  const fit = traits.fit(asked.want, weights);
  const against = traits.against(asked.not);
  // The user's own foods are few: every one is compared, and each is one they eat.
  const mine = ownFoods(sql, owner);
  const theirs = new TraitTable(mine.length, (i) => taken(r, mine[i]!.name));
  const [ownFit, ownAgainst] = [theirs.fit(asked.want, weights), theirs.against(asked.not)];
  const theirOwn = mine.map((c, i) => Object.assign(c, { fit: ownFit[i]!, against: ownAgainst[i]! }));
  const ids = new Set<string>(o.history?.keys() ?? []);
  const weighed = () =>
    weighFoods(
      asked,
      [
        ...catalogueFoods(sql, ids, rows).map((c) => {
          const i = at.get(c.id);
          return Object.assign(c, { fit: i === undefined ? 0 : fit[i]!, against: i === undefined ? 0 : against[i]! });
        }),
        ...theirOwn,
      ],
      weights,
      order,
    );
  const add = (table: 'food_search' | 'food_trigram', by: string, match: string) => {
    for (const x of sql.getAllSync<{ food_id: string }>(`SELECT food_id FROM cat.${table} WHERE ${table} MATCH ? ORDER BY ${by} LIMIT ${CANDIDATES}`, match)) ids.add(x.food_id);
  };
  const like = index.find(query, weights);
  const wanted = asked.wanted === query ? like : index.find(asked.wanted, weights);
  // What has all of what was typed, then the most alike.
  for (const i of topOf(like.match.map((m, i) => m + like.whole[i]!), WRITTEN)) ids.add(known[i]!);
  for (const i of topOf(fit.map((f, i) => (f > 0 ? f + weights.words * wanted.match[i]! + weights.common * (rows[known[i]!]!.use / 5) ** 2 - weights.not * against[i]! : 0)), WRITTEN)) ids.add(known[i]!);
  // One or two letters are half the table: the foods people eat stand for it until there is a third.
  const words = query.trim().length < 3 && ids.size >= WRITTEN ? null : wordQuery(asked.wanted);
  if (words) add('food_search', 'bm25(food_search, 0, 10, 6)', words);
  const found = weighed();
  // Letters are for what no food has in whole words: a slip, a spelling of its own, words run together.
  const tri = found.some((f) => f.whole) ? null : trigramQuery(asked.wanted);
  if (!tri) return { asked, weighed: found };
  add('food_trigram', 'rank', tri);
  return { asked, weighed: weighed() };
}

/** Search the catalogue and the user's own foods, best first; `order`: the region's source order. */
export function searchFoods(
  sql: SqlDb,
  owner: string,
  query: string,
  o: { history?: ReadonlyMap<string, FoodUse>; order?: readonly string[]; limit?: number } = {},
  searches: FoodSearches = foodSearches(),
): RankedFood[] {
  const { asked, weighed } = weighFoodSearch(sql, owner, query, o, searches);
  return rankFoods(asked, weighed, searches.weights, o);
}
