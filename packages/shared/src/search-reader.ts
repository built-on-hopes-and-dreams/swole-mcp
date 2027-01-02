import { z } from 'zod';
import { textWords } from './text-match.ts';
import { createWordNet, into, squash, wordNetSchema } from './word-net.ts';

/**
 * Reads what a typed search means (ADR 0118): which traits are wanted ("easy on the knees", "chest"), which are to be left out
 * ("but not a press"), which words say so, and whether it is simply a name. A small neural network that learned all of it from
 * searches a large language model wrote (scripts/search/train.py); this file only runs it, and knows no word of any language.
 *
 * Each word is the sum of what its letter pieces mean, so a slip or a word never seen is still close to what it is like. The
 * words are then read forwards and backwards, so what "not" covers depends on the sentence, and each trait takes its own evidence.
 */

/** `traits`: what it can read, and what an item of the library has or hasn't. */
export const searchReaderSchema = wordNetSchema.extend({ traits: z.array(z.string()) });
export type SearchReaderModel = z.infer<typeof searchReaderSchema>;

export interface SearchReading {
  words: readonly string[];
  /** For each word: it says nothing by itself (0), is part of what is wanted (1), or of what is left out (2). */
  says: readonly number[];
  /** 0 to 1 for each trait. */
  want: Float32Array;
  not: Float32Array;
  /** 0 to 1: this is the name of a thing, not a description of one. */
  name: number;
}
export interface SearchReader {
  traits: readonly string[];
  read(typed: string): SearchReading;
  /** The traits a thing of this name most likely has, 0 to 1 each: for one nobody has judged. */
  traitsOf(name: string): Float32Array;
}

const read = new WeakMap<SearchReader, Map<string, readonly (readonly [trait: number, has: number])[]>>();
/** The traits a thing of this name more likely has than not, each name read once: for what the user made, which nobody judged. */
export function taken(r: SearchReader, name: string): readonly (readonly [trait: number, has: number])[] {
  let names = read.get(r);
  if (!names) read.set(r, (names = new Map()));
  let t = names.get(name);
  if (!t) names.set(name, (t = [...r.traitsOf(name).entries()].filter(([, p]) => p >= 0.5)));
  return t;
}

export function createSearchReader(model: SearchReaderModel): SearchReader {
  const { tables: t, inContext } = createWordNet(model);
  /** Each trait (a row of the table) adds up its evidence over the words, the strongest counting most. */
  const evidence = (says: readonly Float32Array[], head: string): Float32Array => {
    const [q, c] = [t[`q${head}`]!, t[`c${head}`]!.v];
    const out = new Float32Array(q.rows);
    const s = new Float32Array(says.length);
    for (let r = 0; r < q.rows; r++) {
      let top = -Infinity;
      for (let w = 0; w < says.length; w++) {
        const v = says[w]!;
        let sum = 0;
        for (let j = 0, at = r * q.cols; j < q.cols; j++) sum += v[j]! * q.v[at + j]!;
        s[w] = sum;
        if (sum > top) top = sum;
      }
      let all = 0;
      for (let w = 0; w < says.length; w++) all += Math.exp(s[w]! - top);
      out[r] = squash(top + Math.log(all) + c[r]!);
    }
    return out;
  };
  const said = (states: readonly Float32Array[]): Float32Array[] =>
    states.map((x) => {
      const out = new Float32Array(t.k!.cols);
      into(out, x, t.k!);
      for (let j = 0; j < out.length; j++) out[j] = Math.tanh(out[j]!);
      return out;
    });
  const wordsOf = (text: string) => textWords(text).slice(0, model.words);
  return {
    traits: model.traits,
    read(typed) {
      const words = wordsOf(typed);
      if (!words.length) return { words, says: [], want: new Float32Array(model.traits.length), not: new Float32Array(model.traits.length), name: 0 };
      const states = inContext(words);
      const v = said(states);
      const says = states.map((x) => {
        const out = Float32Array.from(t.t0!.v);
        into(out, x, t.t!);
        return out.indexOf(Math.max(...out));
      });
      return { words, says, want: evidence(v, 'w'), not: evidence(v, 'n'), name: evidence(v, 'm')[0]! };
    },
    traitsOf(name) {
      const words = wordsOf(name);
      return words.length ? evidence(said(inContext(words)), 'a') : new Float32Array(model.traits.length);
    },
  };
}
