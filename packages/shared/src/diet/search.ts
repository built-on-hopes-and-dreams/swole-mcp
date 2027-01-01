/**
 * Food search ranking (lifestyle 2.5, ADR 0118): how alike what was typed is to a food's name, its other names and the searches
 * a large language model wrote for the common foods (`food-searches.json`, made by scripts/foods/searches.ts). The food pack's
 * FTS5 tables and that file give the candidates; this orders them, one food per family (lifestyle 2.5 "Duplicates"). Nothing
 * is known here about any word, and the weights are fitted on labelled searches, not set by hand.
 *
 * Pure, so the scripts measure exactly what the phone runs.
 */
import { z } from 'zod';
import { DIET } from '../lifestyle-constants.ts';
import { likeness, textPieces, textWords } from '../text-match.ts';

export interface FoodCandidate {
  id: string;
  name: string;
  /** Its other names, and the searches written for it. */
  aliases: readonly string[];
  /** How commonly it is eaten, 0 (nobody said) to 5. */
  use?: number;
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

const weight = z.number().min(0).max(1);
/** What `npm run foods:searches -- add` fits on data/foods/golden.json. */
export const foodWeightsSchema = z.object({
  /** How much of the likeness is what was typed rather than the food's name. */
  typed: weight,
  /** What its name or another name of the table adds over the searches written for it. */
  name: weight,
  /** What a food nearly everyone eats adds over one almost nobody does. */
  use: weight,
  /** What the region's first source adds over its last. */
  source: weight,
  /** Listed from this share of the best score up. */
  near: weight,
  /** Less alike than this is no answer. */
  least: weight,
});
export type FoodWeights = z.infer<typeof foodWeightsSchema>;
export const foodSearchesSchema = z.object({
  weights: foodWeightsSchema,
  rows: z.record(z.string(), z.object({ of: z.string().length(8), names: z.array(z.string().min(1)).max(16), use: z.number().int().min(1).max(5) })),
});
export type FoodSearches = z.infer<typeof foodSearchesSchema>;

/** Layer 2, meaning: when no food has all of what was typed, the foods whose meaning is this close follow. */
export const FOOD_MEANING = {
  /** UNTUNED: needs the food vectors, which were never made (ADR 0053). */
  floor: 0.35,
  /** Foods read by meaning before ranking, best cosine first. */
  candidates: 300,
} as const;

interface Typed {
  pieces: ReadonlySet<string>;
  /** How many pieces it has once its last word is whole. */
  closed: number;
}
const typedOf = (query: string): Typed => ({ pieces: textPieces(query, true), closed: textPieces(query).size });
const pieces = new WeakMap<FoodCandidate, readonly ReadonlySet<string>[]>();
/** Its titles in pieces, the name first: kept as long as the candidate is. */
function piecesOf(c: FoodCandidate): readonly ReadonlySet<string>[] {
  let p = pieces.get(c);
  if (!p) pieces.set(c, (p = [c.name, ...c.aliases].map((t) => textPieces(t))));
  return p;
}
/** How alike a title is to what was typed, 1 when it is just that, and whether it has all of it. */
function alike(q: Typed, title: ReadonlySet<string>, w: FoodWeights): { match: number; whole: boolean } {
  let shared = 0;
  for (const p of q.pieces) if (title.has(p)) shared++;
  const whole = shared === q.pieces.size;
  return { whole, match: whole && title.size === q.closed ? 1 : likeness(shared, q.pieces.size, title.size, w) };
}

/**
 * Ranks candidates; one per family: what is called just that, then what you log, then what you made, then by likeness. `order`: the region's source
 * order (DIET.familyOrderIndia for India). `meaning`: the query's cosine per food, once the phone's model has answered; its
 * finds follow when no food has all of what was typed.
 */
export function rankFoods(
  query: string,
  candidates: readonly FoodCandidate[],
  w: FoodWeights,
  o: { history?: ReadonlyMap<string, FoodUse>; order?: readonly string[]; limit?: number; meaning?: ReadonlyMap<string, number> } = {},
): RankedFood[] {
  const order = o.order ?? DIET.familyOrderIndia;
  const typed = typedOf(query);
  if (typed.pieces.size === 0) return [];
  const found = candidates.flatMap((c) => {
    let match = 0;
    let best = 0;
    let whole = false;
    // Its own name is just that, before another thing it is called.
    let just = 0;
    for (const [i, title] of piecesOf(c).entries()) {
      const a = alike(typed, title, w);
      whole ||= a.whole;
      match = Math.max(match, a.match);
      if (a.match === 1) just = Math.max(just, i === 0 ? 2 : 1);
      best = Math.max(best, a.match + (i === 0 ? w.name : 0));
    }
    if (!whole && match < w.least) return [];
    const at = order.indexOf(c.sourceId);
    const use = c.use ?? 0;
    const score = best + (w.use * use) / 5 + (at < 0 ? 0 : (w.source * (order.length - at)) / order.length);
    return [{ c, whole, just, logged: whole ? historyWeight(o.history?.get(c.id)) : 0, mine: whole && c.mine === true, score, use }];
  });
  type Found = (typeof found)[number];
  const better = (a: Found, b: Found) => b.just - a.just || b.logged - a.logged || Number(b.mine) - Number(a.mine) || b.score - a.score;
  const close = w.near * Math.max(...found.map((s) => s.score));
  // One per family: the member that answers best, the main among equals.
  const families = new Map<string, Found>();
  for (const s of found) {
    if (!s.whole && s.score < close) continue;
    const key = s.c.familyId ?? s.c.id;
    const f = families.get(key);
    if (!f || better(s, f) < 0 || (better(s, f) === 0 && s.c.familyMain)) families.set(key, s);
  }
  const ranked = [...families.values()]
    .sort((a, b) => better(a, b) || b.use - a.use || a.c.name.length - b.c.name.length || (a.c.id < b.c.id ? -1 : 1))
    .map(({ c, score, whole }) => ({ id: c.id, score, whole }));
  if (!ranked.some((r) => r.whole)) {
    const named = new Set(ranked.map((r) => r.id));
    const near = candidates.flatMap((c) => ((o.meaning?.get(c.id) ?? 0) >= FOOD_MEANING.floor && !named.has(c.id) ? [{ id: c.id, score: o.meaning!.get(c.id)!, whole: false }] : []));
    ranked.push(...near.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1)));
  }
  return ranked.slice(0, o.limit ?? 50);
}
