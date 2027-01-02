/**
 * Food search ranking (lifestyle 2.5, ADR 0118): how alike what was typed is to a food's name, its other names and the searches a
 * large language model wrote for the common foods, and how well the food is what was meant ("high protein, no egg"), both from
 * `food-searches.json` (scripts/foods/searches.ts). The food pack's FTS5 tables and that file give the candidates; this orders
 * them, one food per family (lifestyle 2.5 "Duplicates"). Nothing is known here about any word, and the weights are fitted on
 * labelled searches, not set by hand.
 *
 * Pure, so the scripts measure exactly what the phone runs.
 */
import { z } from 'zod';
import { DIET } from '../lifestyle-constants.ts';
import { answers, nameness, nearOf, rankWeightsSchema, scoreOf, type Asked, type Evidence, type RankWeights } from '../search-rank.ts';
import { likeness, textPieces, textWords } from '../text-match.ts';

export interface FoodCandidate {
  id: string;
  name: string;
  /** Its other names, and the searches written for it. */
  aliases: readonly string[];
  /** How commonly it is eaten, 0 (nobody said) to 5. */
  use?: number;
  /** How much of what is wanted it is, and the most of what is to be left out (TraitTable). */
  fit?: number;
  against?: number;
  /** The user made it. */
  mine?: boolean;
  sourceId: string;
  familyId: string | null;
  familyMain: boolean;
}

/** The user's history of one food: how many times logged, and the days since each use (newest first). */
export interface FoodUse {
  daysAgo: readonly number[];
}

export interface RankedFood {
  id: string;
  score: number;
  /** One of its names has all of what was typed. */
  whole: boolean;
}

/** The FTS5 query of the word table: every word, as a prefix ("dal mak" → "dal"* "mak"*). Null when nothing is left. */
export function wordQuery(query: string): string | null {
  const w = textWords(query);
  return w.length ? w.map((x) => `"${x}"*`).join(' ') : null;
}

/** Letter trigrams of the query's words (words of 3 letters or more). */
export function trigrams(query: string): string[] {
  const out = new Set<string>();
  for (const w of textWords(query)) for (let i = 0; i + 3 <= w.length; i++) out.add(w.slice(i, i + 3));
  return [...out];
}

/** The FTS5 query of the trigram table: any of the query's trigrams. Null for a query with none. */
export function trigramQuery(query: string): string | null {
  const t = trigrams(query);
  return t.length ? t.map((x) => `"${x}"`).join(' OR ') : null;
}

/** History weight: the sum over uses of 0.5^(days ago / half-life), squashed to 0–1. */
export function historyWeight(use: FoodUse | undefined): number {
  if (!use) return 0;
  const s = use.daysAgo.reduce((a, d) => a + 0.5 ** (Math.max(0, d) / DIET.searchRecencyHalfLifeDays), 0);
  return 1 - 1 / (1 + s);
}

export const foodSearchesSchema = z.object({
  weights: rankWeightsSchema,
  /** `of`: the name it was written for. `use`: how commonly it is eaten. `has`: what it is (packTraits). */
  rows: z.record(z.string(), z.object({ of: z.string().length(8), names: z.array(z.string().min(1)).max(16), use: z.number().int().min(1).max(5), has: z.string() })),
});
export type FoodSearches = z.infer<typeof foodSearchesSchema>;

interface Typed {
  pieces: ReadonlySet<string>;
  /** How many pieces it has once its last word is whole. */
  closed: number;
}
const typedOf = (query: string, typing = true): Typed => ({ pieces: textPieces(query, typing), closed: textPieces(query).size });
const pieces = new WeakMap<FoodCandidate, readonly ReadonlySet<string>[]>();
/** Its titles in pieces, the name first: kept as long as the candidate is. */
function piecesOf(c: FoodCandidate): readonly ReadonlySet<string>[] {
  let p = pieces.get(c);
  if (!p) pieces.set(c, (p = [c.name, ...c.aliases].map((t) => textPieces(t))));
  return p;
}
/** How alike the best title is to a text, 1 when it is just that, which title that is, and whether any has all of it. */
function alike(q: Typed, titles: readonly ReadonlySet<string>[], w: Pick<RankWeights, 'typed'>): { match: number; title: number; whole: boolean } {
  const best = { match: 0, title: 0, whole: false };
  for (const [i, title] of titles.entries()) {
    let shared = 0;
    for (const p of q.pieces) if (title.has(p)) shared++;
    const whole = shared > 0 && shared === q.pieces.size;
    const match = whole && title.size === q.closed ? 1 : likeness(shared, q.pieces.size, title.size, w);
    best.whole ||= whole;
    if (match > best.match) [best.match, best.title] = [match, i];
  }
  return best;
}

/** A candidate next to a search, before any weight but the two a comparison needs: so the others can be fitted on it (scripts/search/fit.ts). */
export interface WeighedFood {
  c: FoodCandidate;
  seen: Evidence;
  whole: boolean;
  /** 2: what was typed is just its name; 1: just another thing it is called. */
  just: 0 | 1 | 2;
}
export function weighFoods(asked: Asked, candidates: readonly FoodCandidate[], w: Pick<RankWeights, 'typed'>, order: readonly string[]): WeighedFood[] {
  const typed = typedOf(asked.typed);
  const wanted = asked.wanted === asked.typed ? null : typedOf(asked.wanted);
  const left = asked.left ? typedOf(asked.left, false) : null;
  return candidates.map((c) => {
    const titles = piecesOf(c);
    const a = alike(typed, titles, w);
    const at = order.indexOf(c.sourceId);
    return {
      c,
      whole: a.whole,
      just: a.match === 1 ? (a.title === 0 ? 2 : 1) : 0,
      seen: { typed: a.match, wanted: wanted ? alike(wanted, titles, w).match : a.match, left: left ? alike(left, titles, w).match : 0, own: a.title === 0, fit: c.fit ?? 0, against: c.against ?? 0, use: (c.use ?? 0) / 5, source: at < 0 ? 0 : (order.length - at) / order.length },
    };
  });
}

/**
 * Ranks candidates, one per family: what is called just that, then what you log and what you made, then by score. `order`: the
 * region's source order (DIET.familyOrderIndia for India).
 */
export function rankFoods(asked: Asked, weighed: readonly WeighedFood[], w: RankWeights, o: { history?: ReadonlyMap<string, FoodUse>; limit?: number } = {}): RankedFood[] {
  if (!asked.words.length) return [];
  const best = weighed.reduce((a, x) => Math.max(a, x.seen.typed, x.seen.wanted), 0);
  const name = nameness(asked, best, w);
  const sure = answers(asked, best, w);
  const found = weighed.map((x) => ({ ...x, score: scoreOf(x.seen, name, w), logged: 0, mine: false }));
  type Found = (typeof found)[number];
  const close = sure ? nearOf(name, w) * found.reduce((a, x) => Math.max(a, x.score), 0) : Infinity;
  const better = (a: Found, b: Found) => b.just - a.just || b.logged - a.logged || Number(b.mine) - Number(a.mine) || b.score - a.score;
  // One per family: the member that answers best, the main among equals.
  const families = new Map<string, Found>();
  for (const x of found) {
    if (!x.whole && x.score < close) continue;
    // What you log and make leads the foods that have a name's words, and all that fit a description.
    if (x.whole || name < 0.5) [x.logged, x.mine] = [historyWeight(o.history?.get(x.c.id)), x.c.mine === true];
    const key = x.c.familyId ?? x.c.id;
    const f = families.get(key);
    if (!f || better(x, f) < 0 || (better(x, f) === 0 && x.c.familyMain)) families.set(key, x);
  }
  return [...families.values()]
    .sort((a, b) => better(a, b) || b.seen.use - a.seen.use || a.c.name.length - b.c.name.length || (a.c.id < b.c.id ? -1 : 1))
    .slice(0, o.limit ?? DIET.searchResults)
    .map(({ c, score, whole }) => ({ id: c.id, score, whole }));
}
