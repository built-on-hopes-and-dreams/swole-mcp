/**
 * Food search ranking on the phone (lifestyle 2.5 "Search", layer 1: words). The food pack's FTS5
 * tables give candidates (word prefixes, and letter trigrams for Hinglish spellings: "makhni" finds
 * "makhani"); this ranks them: how well the words match the name or an alias, then the user's own
 * history (how often, how recently: half-life DIET.searchRecencyHalfLifeDays), then the source order
 * of the user's region and the family's main food. One food per family is shown (lifestyle 2.5
 * "Duplicates"), its main when the main matched.
 *
 * Pure, so the acceptance scripts (scripts/foods/accept.ts) measure exactly what the phone runs.
 * Layer 2 (meaning, MiniLM vectors) blends in once food vectors exist (they are not built yet: the
 * model download was out of reach when the pack was built; ADR 0053).
 */
import { DIET } from '../lifestyle-constants.ts';

export interface FoodCandidate {
  id: string;
  name: string;
  aliases: readonly string[];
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
}

/** Lower case, accents and punctuation gone, words split. */
export function searchWords(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

/** The FTS5 query of the word table: every word, as a prefix ("dal mak" → "dal"* "mak"*). Null when nothing is left. */
export function wordQuery(query: string): string | null {
  const w = searchWords(query);
  return w.length ? w.map((x) => `"${x}"*`).join(' ') : null;
}

/** Letter trigrams of the query's words (words of 3 letters or more). */
export function trigrams(query: string): string[] {
  const out = new Set<string>();
  for (const w of searchWords(query)) for (let i = 0; i + 3 <= w.length; i++) out.add(w.slice(i, i + 3));
  return [...out];
}

/** The FTS5 query of the trigram table: any of the query's trigrams. Null for a query with none. */
export function trigramQuery(query: string): string | null {
  const t = trigrams(query);
  return t.length ? t.map((x) => `"${x}"`).join(' OR ') : null;
}

/** Share of the query's trigrams found in a text (0–1): the spelling-tolerant match. */
function trigramShare(q: readonly string[], text: string): number {
  if (!q.length) return 0;
  const have = new Set(trigrams(text));
  return q.filter((t) => have.has(t)).length / q.length;
}

/**
 * How well a query matches one text (a name or an alias), 0–3: the exact text 3; the text starting
 * with the query 2.5; every query word a word prefix of the text 1.5 plus the share of the text's
 * words the query covers; else the trigram share (spelling variants), at most 1.
 */
export function textMatch(query: string, text: string): number {
  const q = searchWords(query);
  const t = searchWords(text);
  if (!q.length || !t.length) return 0;
  const qs = q.join(' ');
  const ts = t.join(' ');
  if (qs === ts) return 3;
  if (ts.startsWith(`${qs} `)) return 2.5;
  const covered = q.filter((w) => t.some((x) => x.startsWith(w))).length;
  if (covered === q.length) {
    const used = t.filter((x) => q.some((w) => x.startsWith(w))).length;
    return 1.5 + used / t.length;
  }
  return trigramShare(trigrams(query), text) * (covered / q.length + 1) * 0.5;
}

/** History weight: the sum over uses of 0.5^(days ago / half-life), squashed to 0–1. */
export function historyWeight(use: FoodUse | undefined): number {
  if (!use) return 0;
  const s = use.daysAgo.reduce((a, d) => a + 0.5 ** (Math.max(0, d) / DIET.searchRecencyHalfLifeDays), 0);
  return 1 - 1 / (1 + s);
}

/** Blend weights of layer 1 (tuned on the food golden set, data/foods/golden.json). */
export const FOOD_RANK = {
  /** Each history point is worth this much match: a food used often outranks a slightly better spelling match. */
  history: 1.2,
  /** The region's preferred source, linearly down the order. */
  source: 0.3,
  familyMain: 0.1,
  /** Per character of the name: a plain "Rice, cooked" before "Rice, cooked, with butter and herbs". */
  length: 0.004,
} as const;

/**
 * Layer 2, meaning (lifestyle 2.5): the query's cosine with each food's vector (the phone's MiniLM,
 * the shipped food vectors) added into the layer-1 score. UNTUNED: the design tunes these on the food
 * golden set, which needs the food vectors (`npm run foods:embed`, not run yet: no food vectors ship,
 * so no phone uses them). Tune with `npm run foods:accept -- --tune <query-vectors.json>` and set them
 * here. The starting values put a close meaning (cosine 0.6) level with a prefix word match.
 */
export const FOOD_MEANING = {
  /** Score per unit of cosine, beside a word match's 0–3. */
  weight: 2.5,
  /** A food no word matches is listed only from this cosine up. */
  floor: 0.35,
  /** Foods read by meaning before ranking, best cosine first (as many as each FTS table gives). */
  candidates: 300,
} as const;

/**
 * Ranks candidates; one per family. `order`: the region's source order (DIET.familyOrderIndia for
 * India). `meaning`: the query's cosine per food, once the phone's model has answered (layer 2).
 */
export function rankFoods(
  query: string,
  candidates: readonly FoodCandidate[],
  o: { history?: ReadonlyMap<string, FoodUse>; order?: readonly string[]; limit?: number; meaning?: ReadonlyMap<string, number>; blend?: { weight: number; floor: number } } = {},
): RankedFood[] {
  const order = o.order ?? DIET.familyOrderIndia;
  const blend = o.blend ?? FOOD_MEANING;
  const scored = candidates.map((c) => {
    const match = Math.max(textMatch(query, c.name), ...c.aliases.map((a) => textMatch(query, a)));
    const cos = o.meaning?.get(c.id) ?? 0;
    const idx = order.indexOf(c.sourceId as never);
    const source = idx < 0 ? 0 : (FOOD_RANK.source * (order.length - idx)) / order.length;
    const score = match + blend.weight * cos + FOOD_RANK.history * historyWeight(o.history?.get(c.id)) + source + (c.familyMain ? FOOD_RANK.familyMain : 0) - FOOD_RANK.length * c.name.length;
    return { c, match, cos, found: match > 0 || cos >= blend.floor, score };
  });
  // One per family: the member whose words match best (an alias can sit on any member), then the
  // closest in meaning, the main among equals; ranked by the family's best score.
  const families = new Map<string, { best: number; pick: (typeof scored)[number] }>();
  for (const s of scored) {
    if (!s.found) continue;
    const key = s.c.familyId ?? s.c.id;
    const f = families.get(key);
    if (!f) families.set(key, { best: s.score, pick: s });
    else {
      f.best = Math.max(f.best, s.score);
      const p = f.pick;
      if (s.match > p.match || (s.match === p.match && (s.cos > p.cos || (s.cos === p.cos && s.c.familyMain)))) f.pick = s;
    }
  }
  return [...families.values()]
    .sort((a, b) => b.best - a.best || (a.pick.c.id < b.pick.c.id ? -1 : 1))
    .slice(0, o.limit ?? 50)
    .map((f) => ({ id: f.pick.c.id, score: f.best }));
}
