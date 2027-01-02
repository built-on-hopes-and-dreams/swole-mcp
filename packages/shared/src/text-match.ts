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

/** Fitted on labelled searches (scripts/search/fit.ts); nobody sets it by hand. */
export interface MatchWeights {
  /** How much of the likeness is what was typed (the rest is the title): 1 would not care how much longer a title is. */
  typed: number;
}

/** Shared pieces over the pieces of both, 0 to 1; 1 is the same words, in any order. */
export const likeness = (shared: number, typed: number, title: number, w: MatchWeights): number => (shared === 0 ? 0 : shared / (w.typed * typed + (1 - w.typed) * title));

/** How alike each item is to what was typed, by its place in the list the index was made from. */
export interface TitleMatches {
  /** Likeness of its best title, 0 when it shares nothing; 1 is exactly that, in any word order. */
  match: Float32Array;
  /** Which title that was: 0 is the item's own name. */
  title: Uint16Array;
  /** 1: that or another title has all of what was typed. */
  whole: Uint8Array;
}

export interface TextIndex {
  /** `typing`: the last word may not be whole yet. */
  find(typed: string, weights: MatchWeights, typing?: boolean): TitleMatches;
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
    find(typed, weights, typing = true) {
      grow(Infinity);
      if (shared.length !== owner.length) shared = new Uint16Array(owner.length);
      const pieces = textPieces(typed, typing);
      const closed = typing ? textPieces(typed).size : pieces.size;
      const touched: number[] = [];
      for (const p of pieces)
        for (const at of where.get(p) ?? []) if (shared[at]!++ === 0) touched.push(at);
      const out = { match: new Float32Array(items.length), title: new Uint16Array(items.length), whole: new Uint8Array(items.length) };
      for (const at of touched) {
        const n = shared[at]!;
        shared[at] = 0;
        const item = owner[at]!;
        const whole = n === pieces.size;
        if (whole) out.whole[item] = 1;
        const match = whole && size[at] === closed ? 1 : Math.fround(likeness(n, pieces.size, size[at]!, weights));
        if (match > out.match[item]! || (match === out.match[item]! && nth[at]! < out.title[item]!)) [out.match[item], out.title[item]] = [match, nth[at]!];
      }
      return out;
    },
  };
}

// ── what a library ships for its searches ─────────────────────────────────────

/** Names an item's searches were written for: another name or alias needs them written again. */
export const titlesHash = (e: { name: string; aliases: readonly string[] }): string => textHash([e.name, ...e.aliases].join('\n'));
