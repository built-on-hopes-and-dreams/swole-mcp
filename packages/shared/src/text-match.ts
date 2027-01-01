import { z } from 'zod';
import { muscleGroupShares } from './exercises.ts';
import type { MuscleAllocation } from './muscles/types.ts';
import { textHash } from './search-vectors.ts';

/**
 * How alike two short texts are written, for search boxes (ADR 0118). No words are known here: a text is the set of its
 * two- and three-letter pieces, each word with its edges, so a slip, another word order or words run together still share most of them.
 * What words mean comes from the titles themselves: names, and the searches a language model wrote for each item.
 */

/** Lower case, Latin accents gone, split at everything that is no letter, vowel sign or digit. */
export function textWords(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);
}

/** The pieces of a text. `typing`: its last word may not be whole yet, so its end is left open. */
export function textPieces(text: string, typing = false): Set<string> {
  const out = new Set<string>();
  const ws = textWords(text);
  ws.forEach((w, i) => {
    const open = typing && i === ws.length - 1;
    const p = open ? ` ${w}` : ` ${w} `;
    for (let j = 0; j + 2 <= p.length; j++) {
      out.add(p.slice(j, j + 2));
      if (j + 3 <= p.length) out.add(p.slice(j, j + 3));
    }
  });
  return out;
}

/** What `scripts/catalog/searches.ts fit` finds on labelled searches; nobody sets these by hand. */
export interface MatchWeights {
  /** How much of the likeness is what was typed (the rest is the title): 1 would not care how much longer a title is. */
  typed: number;
}

/** Shared pieces over the pieces of both, 0 to 1; 1 is the same words, in any order. */
export const likeness = (shared: number, typed: number, title: number, w: MatchWeights): number => (shared === 0 ? 0 : shared / (w.typed * typed + (1 - w.typed) * title));

export interface TitleMatch {
  /** Likeness of the best title; 1 is exactly that, in any word order. */
  match: number;
  /** Which title that was: 0 is the item's own name. */
  title: number;
  /** That or another title has all of what was typed. */
  whole: boolean;
}

export interface TextIndex {
  /** The items at least `least` alike to what was typed, or with all of it, by their place in the list the index was made from. */
  find(typed: string, weights: MatchWeights & { least: number }): Map<number, TitleMatch>;
  /** Reads titles in for about this long; true once it has them all. A search reads in what is left. */
  grow(ms: number): boolean;
}

/** An index over items that go by several titles, the name first. Made once per list; a search reads only the pieces typed. */
export function createTextIndex(items: readonly (readonly string[])[]): TextIndex {
  const owner: number[] = [];
  const nth: number[] = [];
  const size: number[] = [];
  const where = new Map<string, number[]>();
  let next = 0;
  let shared = new Uint16Array(0);
  const grow = (ms: number): boolean => {
    const until = Date.now() + ms;
    while (next < items.length) {
      const item = next++;
      items[item]!.forEach((title, n) => {
        const pieces = textPieces(title);
        const at = owner.length;
        owner.push(item);
        nth.push(n);
        size.push(pieces.size);
        for (const p of pieces) {
          const list = where.get(p);
          if (list) list.push(at);
          else where.set(p, [at]);
        }
      });
      if (next % 32 === 0 && Date.now() >= until) break;
    }
    return next === items.length;
  };
  return {
    grow,
    find(typed, weights) {
      grow(Infinity);
      if (shared.length !== owner.length) shared = new Uint16Array(owner.length);
      const pieces = textPieces(typed, true);
      const closed = textPieces(typed).size;
      const touched: number[] = [];
      for (const p of pieces)
        for (const at of where.get(p) ?? []) if (shared[at]!++ === 0) touched.push(at);
      const out = new Map<number, TitleMatch>();
      for (const at of touched) {
        const n = shared[at]!;
        shared[at] = 0;
        const whole = n === pieces.size;
        const match = whole && size[at] === closed ? 1 : likeness(n, pieces.size, size[at]!, weights);
        if (!whole && match < weights.least) continue;
        const best = out.get(owner[at]!);
        if (!best) out.set(owner[at]!, { match, title: nth[at]!, whole });
        else {
          best.whole ||= whole;
          if (match > best.match || (match === best.match && nth[at]! < best.title)) [best.match, best.title] = [match, nth[at]!];
        }
      }
      return out;
    },
  };
}

// ── what a library ships for its searches ─────────────────────────────────────

const weight = z.number().min(0).max(1);
/** What was fitted on labelled searches (`scripts/catalog/searches.ts`). */
export const searchWeightsSchema = z.object({
  typed: weight,
  /** What the item's own name adds over the other things it is called. */
  name: weight,
  /** What an exercise nearly every programme has adds over one almost nobody does. */
  use: weight,
  /** What being like the first find adds for the others: the same muscles at work. */
  alike: weight,
  /** Listed from this share of the best score up. */
  near: weight,
  /** Less alike than this is no answer. */
  least: weight,
});
export type SearchWeights = z.infer<typeof searchWeightsSchema>;

/** What an exercise can be asked for by, and the words lifters use for each: muscles, gear, types and movements. */
const factWords = z.record(z.string(), z.array(z.string()));
export const searchFactsSchema = z.object({ muscle: factWords, equipment: factWords, category: factWords, pattern: factWords,
  /** Words that add nothing to what is asked for ("best", "exercises"). */
  plain: z.array(z.string()),
  /** What to list first for each thing asked for (`askKey`), best first. */
  first: z.record(z.string(), z.array(z.string())) });
export type SearchFacts = z.infer<typeof searchFactsSchema>;
export type FactKind = Exclude<keyof SearchFacts, 'plain' | 'first'>;
const KINDS: readonly FactKind[] = ['muscle', 'equipment', 'category', 'pattern'];
export interface Fact {
  kind: FactKind;
  id: string;
}

/** The searches a language model wrote for each exercise, how common it is, the words learned to stand for each other, and the fitted weights. */
export const librarySearchesSchema = z.object({
  weights: searchWeightsSchema,
  same: z.record(z.string(), z.array(z.string())),
  facts: searchFactsSchema,
  rows: z.record(z.string(), z.object({ of: z.string().length(8), names: z.array(z.string().min(1)).max(12), use: z.number().int().min(1).max(5) })),
});
export type LibrarySearches = z.infer<typeof librarySearchesSchema>;

/** Names an item's searches were written for: another name or alias needs them written again. */
export const titlesHash = (e: { name: string; aliases: readonly string[] }): string => textHash([e.name, ...e.aliases].join('\n'));
export const staleSearches = (s: LibrarySearches, items: readonly { id: string; name: string; aliases: readonly string[] }[]): string[] => items.filter((e) => s.rows[e.id]?.of !== titlesHash(e)).map((e) => e.id);

/**
 * A name nobody wrote searches for (your own exercise, one newer than this app), and the other ways to write it with the words
 * learned to stand for each other: "Incline DB row" is also "incline dumbbell row".
 */
export function otherWays(name: string, same: LibrarySearches['same']): string[] {
  const ws = textWords(name);
  const out = new Set<string>();
  for (let i = 0; i < ws.length; i++)
    for (const n of [1, 2])
      if (i + n <= ws.length) for (const y of same[ws.slice(i, i + n).join(' ')] ?? []) out.add([...ws.slice(0, i), y, ...ws.slice(i + n)].join(' '));
  return [...out];
}

/** One thing asked for, however it was said: "back" and "back day" are the same facts. */
export const askKey = (any: readonly Fact[]): string => any.map((f) => `${f.kind}:${f.id}`).sort().join('+');

const factPhrases = new WeakMap<SearchFacts, Map<string, Fact[]>>();
function phrasesOf(facts: SearchFacts): Map<string, Fact[]> {
  let m = factPhrases.get(facts);
  if (!m) {
    factPhrases.set(facts, (m = new Map()));
    for (const kind of KINDS)
      for (const [id, phrases] of Object.entries(facts[kind]))
        for (const p of phrases) {
          const k = textWords(p).join(' ');
          const at = m.get(k);
          if (at) at.push({ kind, id });
          else m.set(k, [{ kind, id }]);
        }
  }
  return m;
}
/** Longest words-for-a-fact: "lower back" before "back". */
const LONGEST = 4;
/**
 * What was typed when every word of it asks for a muscle, gear, a type or a movement ("db chest"): each phrase with the facts it
 * can stand for, any of which will do. Words that add nothing are passed over ("best chest exercises"). Null when any other word is
 * left over: then it is a name being typed. `halfTyped`: the last one may be on its way to a word that adds nothing ("best leg ex").
 */
export function readFacts(typed: string, facts: SearchFacts, halfTyped = false): Fact[][] | null {
  const ws = textWords(typed);
  const phrases = phrasesOf(facts);
  const out: Fact[][] = [];
  for (let i = 0; i < ws.length; ) {
    let n = Math.min(LONGEST, ws.length - i);
    while (n > 0 && !phrases.has(ws.slice(i, i + n).join(' '))) n--;
    if (n === 0) {
      const last = halfTyped && i === ws.length - 1;
      if (!facts.plain.some((p) => p === ws[i] || (last && p.startsWith(ws[i]!)))) return null;
      i++;
      continue;
    }
    out.push(phrases.get(ws.slice(i, i + n).join(' '))!);
    i += n;
  }
  return out.length ? out : null;
}
/** Nothing but words that add nothing ("workout"): it asks for everything. */
export const asksForAll = (typed: string, facts: SearchFacts): boolean => {
  const ws = textWords(typed);
  return ws.length > 0 && ws.every((w) => facts.plain.includes(w));
};

/** A muscle group counts for an exercise when it does at least this share of the work. */
export const MUSCLE_COUNTS = 0.2;
interface HasFacts {
  muscles: MuscleAllocation;
  equipment: readonly string[];
  categories: readonly string[];
  movementPattern: string;
}
/** 0 to 1: how much of their work two exercises leave to the same muscle groups. */
export function sameWork(a: { muscles: MuscleAllocation }, b: { muscles: MuscleAllocation }): number {
  const other = muscleGroupShares(b.muscles);
  let same = 0;
  for (const [g, share] of muscleGroupShares(a.muscles)) same += Math.min(share, other.get(g) ?? 0);
  return Math.min(1, same);
}
/** What each exercise works, and what most: worked out once. */
const worked = new WeakMap<HasFacts, { groups: ReadonlyMap<string, number>; main: string | undefined }>();
/**
 * How much an exercise is what was asked for, 0 when it isn't. Gear, types and movements all have to be true of it; of the muscles
 * asked for ("chest and triceps"), its main one has to be among them, and the more of them it works the better it fits: a row is
 * more of a "back" lift than a shrug.
 */
export function factFit(e: HasFacts, asked: readonly (readonly Fact[])[]): number {
  let work = worked.get(e);
  if (!work) {
    const groups = muscleGroupShares(e.muscles) as ReadonlyMap<string, number>;
    worked.set(e, (work = { groups, main: [...groups].sort((a, b) => b[1] - a[1])[0]?.[0] }));
  }
  const { groups, main } = work;
  const muscles = new Set(asked.flatMap((any) => any.filter((f) => f.kind === 'muscle').map((f) => f.id)));
  const works = main !== undefined && muscles.has(main) ? [...muscles].map((id) => groups.get(id) ?? 0).filter((share) => share >= MUSCLE_COUNTS) : [];
  let fit = works.length + works.reduce((s, x) => s + x, 0);
  for (const any of asked) {
    const has = any.some((f) => (f.kind === 'equipment' ? e.equipment.includes(f.id) : f.kind === 'category' ? e.categories.includes(f.id) : f.kind === 'pattern' && e.movementPattern === f.id));
    if (has) fit += 1;
    else if (works.length === 0 || !any.some((f) => f.kind === 'muscle')) return 0;
  }
  return fit;
}
