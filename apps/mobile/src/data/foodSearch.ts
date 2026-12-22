/**
 * Food search on the phone (lifestyle 2.5, layers 1 and 2): always the local catalogue made from the
 * food pack, never the server. Candidates come from the two FTS5 tables (word prefixes; letter trigrams for
 * spellings), plus the user's own foods; @swole/shared's rankFoods orders them with the user's history.
 * The acceptance scripts (scripts/foods/accept.ts) run this same function on a catalogue made from the pack.
 */
import { CATALOGUE_ACCOUNT, DIET, rankFoods, textMatch, trigramQuery, wordQuery, type FoodCandidate, type FoodUse, type RankedFood } from '@swole/shared';
import type { SqlDb } from './sqlite';

/** Candidates read from each FTS table before ranking. */
const CANDIDATES = 300;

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
  const out = new Map<string, number[]>();
  for (const r of rows) (out.get(r.food_id) ?? out.set(r.food_id, []).get(r.food_id)!).push(r.ago);
  return new Map([...out].map(([id, daysAgo]) => [id, { daysAgo }]));
}

/**
 * Search the catalogue and the user's own foods; `order`: the region's source order. `meaning`: the
 * foods closest to the query by meaning with their cosine (foodMeaning.ts), once the phone's model has
 * answered: they join the candidates and their cosine joins the score (layer 2).
 */
export function searchFoods(
  sql: SqlDb,
  owner: string,
  query: string,
  o: { history?: ReadonlyMap<string, FoodUse>; order?: readonly string[]; limit?: number; meaning?: ReadonlyMap<string, number>; blend?: { weight: number; floor: number } } = {},
): RankedFood[] {
  const ids = new Set<string>(o.meaning?.keys());
  const words = wordQuery(query);
  if (words) for (const r of sql.getAllSync<{ food_id: string }>(`SELECT food_id FROM cat.food_search WHERE food_search MATCH ? ORDER BY bm25(food_search, 0, 10, 6) LIMIT ${CANDIDATES}`, words)) ids.add(r.food_id);
  const tri = trigramQuery(query);
  if (tri) for (const r of sql.getAllSync<{ food_id: string }>(`SELECT food_id FROM cat.food_trigram WHERE food_trigram MATCH ? ORDER BY rank LIMIT ${CANDIDATES}`, tri)) ids.add(r.food_id);
  const cat = ids.size ? sql.getAllSync<CandidateRow>(`${DETAILS('cat')} AND f.id IN (SELECT value FROM json_each(?))`, CATALOGUE_ACCOUNT, JSON.stringify([...ids])) : [];
  // The user's own foods are few: every one is matched in full, by words or (embedded on the phone) by meaning.
  const own = sql.getAllSync<CandidateRow>(DETAILS('main'), owner).filter((r) => textMatch(query, r.name) > 0 || !!o.meaning?.has(r.id));
  return rankFoods(query, [...cat, ...own].map(candidate), o);
}
