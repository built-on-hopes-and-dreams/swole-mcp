import { z } from 'zod';
import type { SearchReader, SearchReading } from './search-reader.ts';

/**
 * Puts together what is known of an item for a search (ADR 0118): how alike it is written, and how well it is what was meant
 * (search-reader.ts). A name being typed goes by its letters, anything else by what it means; between the two there is no switch
 * but a slope, and every number in it was fitted on labelled searches (scripts/search/fit.ts), none set by hand.
 */
const number = z.number().min(0);
export const rankWeightsSchema = z.object({
  /** How much of a likeness is what was typed, the rest the title (text-match.ts). */
  typed: z.number().min(0).max(1),
  /** From letters to meaning: how steep the slope is, at which likeness of the best title it turns, and what being sure of a name adds. */
  steep: number,
  turn: number,
  named: number,
  /** Going by letters: what the item's own name adds over its other titles, how common it is, where it comes from, what it means. */
  own: number,
  use: number,
  source: number,
  also: number,
  alsoNot: number,
  /** Going by meaning: how much a thing that is a bit of everything loses, the words that say what is wanted, how common it is. */
  many: number,
  words: number,
  common: number,
  /** What is to be left out: by what the item is, and by the words of its titles, from this likeness up. */
  not: number,
  left: number,
  leftFrom: number,
  /** Listed from this share of the best score up: for a name, and for a meaning. */
  near: z.number().min(0).max(1),
  nearMeant: z.number().min(0).max(1),
  /** No answer below this: how alike a title is, or how sure the strongest wish. */
  least: z.number().min(0).max(1),
  leastMeant: z.number().min(0).max(1),
});
export type RankWeights = z.infer<typeof rankWeightsSchema>;

/** What a search says, split into the texts to compare. */
export interface Asked extends SearchReading {
  /** All of it, the words that say what is wanted, and those that say what to leave out. */
  typed: string;
  wanted: string;
  left: string;
}
export function readAsked(reader: SearchReader, typed: string): Asked {
  const r = reader.read(typed);
  const of = (k: number) => r.words.filter((_, i) => r.says[i] === k).join(' ');
  return { ...r, typed, wanted: of(1) || typed, left: of(2) };
}

/** An item next to a search. */
export interface Evidence {
  /** Likeness of its best title to all that was typed, to the wanted words, and to those left out: 0 to 1. */
  typed: number;
  wanted: number;
  left: number;
  /** Its own name is as alike as any other title. */
  own: boolean;
  /** How much of what is wanted it is, and the most of what is to be left out: 0 to 1 (TraitTable). */
  fit: number;
  against: number;
  /** 0 to 1. */
  use: number;
  source: number;
}

const NOTHING = 0.05;
/** What each item of a list has or hasn't, kept by trait, so a search reads only the few traits it asks for. */
export class TraitTable {
  private readonly by = new Map<number, { at: number[]; has: number[] }>();
  private readonly many: Float32Array;
  constructor(
    readonly size: number,
    of: (item: number) => Iterable<readonly [trait: number, has: number]>,
  ) {
    const sum = new Float32Array(size);
    for (let i = 0; i < size; i++)
      for (const [t, has] of of(i)) {
        let col = this.by.get(t);
        if (!col) this.by.set(t, (col = { at: [], has: [] }));
        col.at.push(i);
        col.has.push(has);
        sum[i]! += has * has;
      }
    const mean = sum.reduce((a, b) => a + Math.sqrt(b), 0) / Math.max(1, size) || 1;
    this.many = sum.map((x) => Math.sqrt(x) / mean || 1);
  }
  /** Of each item, the share of the wanted traits it has, each counted as sure as it was read; less for one that has a bit of everything. */
  fit(want: Float32Array, w: Pick<RankWeights, 'many'>): Float32Array {
    const out = new Float32Array(this.size);
    let all = 0;
    for (let t = 0; t < want.length; t++) {
      const p = want[t]!;
      if (p <= NOTHING) continue;
      all += p;
      const col = this.by.get(t);
      if (col) for (let k = 0; k < col.at.length; k++) out[col.at[k]!]! += p * col.has[k]!;
    }
    const by = 1 / Math.max(all, UNSURE);
    for (let i = 0; i < out.length; i++) if (out[i]! > 0) out[i] = (out[i]! * by) / this.many[i]! ** w.many;
    return out;
  }
  /** Of each item, the surest of the traits to be left out that it has. */
  against(not: Float32Array): Float32Array {
    const out = new Float32Array(this.size);
    for (let t = 0; t < not.length; t++) {
      const p = not[t]!;
      const col = p > NOTHING ? this.by.get(t) : undefined;
      if (col) for (let k = 0; k < col.at.length; k++) out[col.at[k]!] = Math.max(out[col.at[k]!]!, p * col.has[k]!);
    }
    return out;
  }
}
/** A wish less sure than this all told is not made up to a whole one. */
const UNSURE = 0.3;

/** How much a search is the name of something, 0 to 1, by how alike the best title is and by how it reads. */
export function nameness(asked: Pick<Asked, 'name'>, best: number, w: RankWeights): number {
  const x = w.steep * (best - w.turn) + w.named * (asked.name - 0.5);
  return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, x))));
}
/** An item's score, for how much of a name the search is. */
export function scoreOf(e: Evidence, name: number, w: RankWeights): number {
  const text = e.typed + (e.own && e.typed > 0 ? w.own : 0) + w.use * e.use + w.source * e.source + w.also * e.fit - w.alsoNot * e.against;
  // Squared: what everybody does stands out from what many do.
  const meant = e.fit + w.words * e.wanted + w.common * e.use ** 2 - w.not * e.against - w.left * Math.max(0, e.left - w.leftFrom);
  return name * text + (1 - name) * meant;
}
/** The share of the best score that is still listed. */
export const nearOf = (name: number, w: RankWeights): number => name * w.near + (1 - name) * w.nearMeant;
/** Whether anything answers: a title alike enough, or a wish that was surely read. */
export const answers = (asked: Asked, best: number, w: RankWeights): boolean => best >= w.least || Math.max(...asked.want) >= w.leastMeant;

// ── traits in a file ──────────────────────────────────────────────────────────

/** One printable letter for each trait: what an item has is a short word in the file. */
const FIRST = 48;
export const packTraits = (has: readonly number[]): string => String.fromCharCode(...has.map((t) => (t + FIRST >= 92 ? t + FIRST + 1 : t + FIRST)));
export function unpackTraits(packed: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < packed.length; i++) {
    const c = packed.charCodeAt(i);
    out.push((c > 92 ? c - 1 : c) - FIRST);
  }
  return out;
}
