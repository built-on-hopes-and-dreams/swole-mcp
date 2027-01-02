import { z } from 'zod';
import { textWords } from './text-match.ts';

// Both runtimes have it (Node 16+, Hermes); the shared lib is plain ES2022.
declare function atob(data: string): string;

/**
 * Reads what a typed search means (ADR 0118): which traits are wanted ("easy on the knees", "chest"), which are to be left out
 * ("but not a press"), which words say so, and whether it is simply a name. A small neural network that learned all of it from
 * searches a large language model wrote (scripts/search/train.py); this file only runs it, and knows no word of any language.
 *
 * Each word is the sum of what its letter pieces mean, so a slip or a word never seen is still close to what it is like. The
 * words are then read forwards and backwards, so what "not" covers depends on the sentence, and each trait takes its own evidence.
 */

const tensor = z.object({ shape: z.array(z.number().int().positive()), /** value = byte × scale, a scale for each row */ scale: z.array(z.number()), data: z.string() });
export const searchReaderSchema = z.object({
  /** What it can read, and what an item of the library has or hasn't. */
  traits: z.array(z.string()),
  /** The most words read, and pieces of one word. */
  words: z.number().int().positive(),
  pieces: z.number().int().positive(),
  tensors: z.record(z.string(), tensor),
});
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

const CRC = /* @__PURE__ */ (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
/** CRC-32 over UTF-8, the same as Python's zlib: which row of the table a piece has. */
function crc32(s: string): number {
  let c = 0xffffffff;
  const byte = (b: number) => (c = CRC[(c ^ b) & 255]! ^ (c >>> 8));
  for (const ch of s) {
    const p = ch.codePointAt(0)!;
    if (p < 0x80) byte(p);
    else if (p < 0x800) (byte(0xc0 | (p >> 6)), byte(0x80 | (p & 63)));
    else if (p < 0x10000) (byte(0xe0 | (p >> 12)), byte(0x80 | ((p >> 6) & 63)), byte(0x80 | (p & 63)));
    else (byte(0xf0 | (p >> 18)), byte(0x80 | ((p >> 12) & 63)), byte(0x80 | ((p >> 6) & 63)), byte(0x80 | (p & 63)));
  }
  return (c ^ 0xffffffff) >>> 0;
}

interface Table {
  rows: number;
  cols: number;
  v: Float32Array;
}
function unpack(t: z.infer<typeof tensor>): Table {
  const [rows, cols] = t.shape.length === 1 ? [1, t.shape[0]!] : [t.shape[0]!, t.shape[1]!];
  const text = atob(t.data);
  const v = new Float32Array(rows * cols);
  for (let i = 0; i < v.length; i++) v[i] = ((text.charCodeAt(i) << 24) >> 24) * t.scale[(i / cols) | 0]!;
  return { rows, cols, v };
}
const squash = (x: number) => 1 / (1 + Math.exp(-x));
/** out += x · table, for the columns from `at`. */
function into(out: Float32Array, x: Float32Array, { cols, v }: Table, at = 0, n = out.length): void {
  for (let i = 0; i < x.length; i++) {
    const xi = x[i]!;
    if (xi === 0) continue;
    const row = i * cols + at;
    for (let j = 0; j < n; j++) out[j]! += xi * v[row + j]!;
  }
}

/** The words of the last few searches are kept, since the next letter asks for all but one of them again. */
const KEPT = 400;

export function createSearchReader(model: SearchReaderModel): SearchReader {
  const t = Object.fromEntries(Object.entries(model.tensors).map(([k, x]) => [k, unpack(x)])) as Record<string, Table>;
  const { e } = t as { e: Table };
  const size = e.cols;
  const memory = t.fh!.rows;
  const meant = new Map<string, Float32Array>();
  const wordOf = (w: string): Float32Array => {
    const had = meant.get(w);
    if (had) return had;
    const s = `<${w}>`;
    const parts = new Set([`${w}#`]);
    // Python counts letters, not UTF-16 units.
    const letters = [...s];
    for (const n of [2, 3, 4]) for (let i = 0; i + n <= letters.length; i++) parts.add(letters.slice(i, i + n).join(''));
    const used = [...parts].slice(0, model.pieces);
    const out = new Float32Array(size);
    for (const p of used) {
      const row = ((crc32(p) % (e.rows - 1)) + 1) * size;
      for (let j = 0; j < size; j++) out[j]! += e.v[row + j]!;
    }
    const by = 1 / Math.sqrt(used.length);
    for (let j = 0; j < size; j++) out[j]! *= by;
    if (meant.size >= KEPT) meant.clear();
    meant.set(w, out);
    return out;
  };
  /** One reading direction: a gated recurrent layer, a state for each word. */
  const along = (d: 'f' | 'b', xs: readonly Float32Array[]): Float32Array[] => {
    const [x, h, bias] = [t[`${d}x`]!, t[`${d}h`]!, t[`${d}0`]!.v];
    const out = new Array<Float32Array>(xs.length);
    let state = new Float32Array(memory);
    for (let k = 0; k < xs.length; k++) {
      const at = d === 'f' ? k : xs.length - 1 - k;
      const g = Float32Array.from(bias);
      into(g, xs[at]!, x);
      const gates = g.subarray(0, 2 * memory);
      into(gates, state, h);
      const held = new Float32Array(memory);
      for (let j = 0; j < memory; j++) held[j] = squash(g[memory + j]!) * state[j]!;
      const fresh = g.subarray(2 * memory);
      into(fresh, held, h, 2 * memory);
      const next = new Float32Array(memory);
      for (let j = 0; j < memory; j++) {
        const open = squash(g[j]!);
        next[j] = (1 - open) * state[j]! + open * Math.tanh(fresh[j]!);
      }
      out[at] = state = next;
    }
    return out;
  };
  const inContext = (words: readonly string[]): Float32Array[] => {
    const xs = words.map(wordOf);
    const [f, b] = [along('f', xs), along('b', xs)];
    return xs.map((x, i) => {
      const all = new Float32Array(2 * memory + size);
      all.set(f[i]!);
      all.set(b[i]!, memory);
      all.set(x, 2 * memory);
      return all;
    });
  };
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
