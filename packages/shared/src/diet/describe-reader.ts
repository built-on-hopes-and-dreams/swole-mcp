import { z } from 'zod';
import { createWordNet, into, wordNetSchema } from '../word-net.ts';

/**
 * Reads what someone says they ate (ADR 0121): "do roti, ek katori dal aur 150 g paneer, no sugar" is two rotis, a katori of dal and
 * 150 g of paneer. A small neural network that learned it from sentences a large language model wrote and marked
 * (scripts/search/train_describe.py) says of each word whether it is a food, an amount, a measure, a size or something not eaten,
 * and which food an amount goes with. It knows no word by itself, and says nothing that wasn't said: no amount stays no amount.
 */
export const describeReaderSchema = wordNetSchema.extend({ tags: z.array(z.string()), values: z.array(z.string()), units: z.array(z.string()), sizes: z.array(z.string()) });
export type DescribeReaderModel = z.infer<typeof describeReaderSchema>;

export type SaidSize = 'small' | 'medium' | 'large';
export interface SaidFood {
  /** The food, in the words it was said in. */
  food: string;
  /** How many or how much, as said; null when nothing said it. */
  amount: number | null;
  /** The measure said ("katori", "g", "slice"), or null. */
  unit: string | null;
  size: SaidSize | null;
  /** All that was said about it, as it was typed: "1 medium roti". */
  words: string;
}
export type DescribeReader = (text: string) => SaidFood[];

/** The value of a digit of any script: each script has its ten in a row, from a zero that no digit stands before. */
function digitOf(ch: string): number {
  let n = 0;
  for (let p = ch.codePointAt(0)! - 1; n < 9 && /\p{Nd}/u.test(String.fromCodePoint(p)); p--) n++;
  return n;
}

interface Token {
  text: string;
  at: number;
  end: number;
}
/** Numbers, words and single signs; where each stands in what was typed. The same as `tokens` in train_describe.py. */
function tokensOf(text: string): Token[] {
  // Letter by letter, so that a place in the plain text is a place in the typed one.
  const from: number[] = [];
  let plain = '';
  let at = 0;
  for (const ch of text) {
    // "2½" is two and a half, not 21/2; and digits of any script are digits.
    if (/\p{No}/u.test(ch)) (from.push(at), (plain += ' '));
    for (const c of (/\p{Nd}/u.test(ch) ? String(digitOf(ch)) : ch).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')) {
      for (let k = 0; k < c.length; k++) from.push(at);
      plain += c;
    }
    at += ch.length;
  }
  from.push(text.length);
  // "1,000" is a thousand, and "1,5" one and a half.
  const number = (s: string) => (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.'));
  return [...plain.matchAll(/\d{1,3}(?:,\d{3})+(?:\.\d+)?(?!\d)|\d+(?:[.,]\d+)?|[\p{L}\p{M}]+|[^\p{L}\p{M}\p{N}\s_]/gu)].map((m) => ({ text: number(m[0]), at: from[m.index]!, end: from[m.index + m[0].length - 1]! + 1 }));
}

/** What the digits in an amount come to ("1/2", "1 1/2", "2-3" the middle), or null: arithmetic, the same as `literal` in train_describe.py. */
export function digitsIn(words: readonly string[]): number | null {
  const text = words.join(' ');
  const part = /(\d+) [/\u2044] (\d+)/;
  const f = part.exec(text);
  const rest = [...text.replace(new RegExp(part, 'g'), '').matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
  if (f && Number(f[2]) > 0) return Number(f[1]) / Number(f[2]) + (rest[0] ?? 0);
  return rest.length ? rest.reduce((a, b) => a + b, 0) / rest.length : null;
}

/** How much speaks against two numbers for one food, and against an amount across a comma, beside what was read (a logit). */
const AGAINST = 8;
/** How many ways to place the amounts are followed at once. */
const WAYS = 16;

interface Part {
  tag: string;
  /** The tokens from `from` up to `to`. */
  from: number;
  to: number;
}

export function createDescribeReader(model: DescribeReaderModel): DescribeReader {
  const { tables, inContext } = createWordNet(model);
  const head = (h: string, states: readonly Float32Array[]) =>
    states.map((x) => {
      const out = Float32Array.from(tables[`c${h}`]!.v);
      into(out, x, tables[`w${h}`]!);
      return out;
    });
  /** What the words of a part say together. */
  const best = (rows: readonly Float32Array[], p: Part): number => {
    const sum = new Float32Array(rows[0]!.length);
    for (let i = p.from; i < p.to; i++) rows[i]!.forEach((v, k) => (sum[k]! += v));
    return sum.indexOf(Math.max(...sum));
  };
  return (text) => {
    // More than it reads at once is read in parts, each up to a comma or the like.
    const all = tokensOf(text);
    const out: SaidFood[] = [];
    while (all.length) {
      let n = all.length;
      if (n > model.words) for (n = model.words; n > 1 && /[\p{L}\p{N}]/u.test(all[n - 1]!.text); ) n--;
      out.push(...read(text, all.splice(0, n > 1 ? n : model.words)));
    }
    return out;
  };
  function read(text: string, tokens: readonly Token[]): SaidFood[] {
    const states = inContext(tokens.map((t) => t.text.replace(/\d/g, '0')));
    const [tags, back, values, units, sizes] = ['t', 'b', 'v', 'u', 's'].map((h) => head(h, states)) as [Float32Array[], Float32Array[], Float32Array[], Float32Array[], Float32Array[]];
    const parts: Part[] = [];
    tags.forEach((row, i) => {
      const tag = model.tags[row.indexOf(Math.max(...row))]!;
      if (!tag) return;
      const last = parts[parts.length - 1];
      if (tag === tag.toLowerCase() && last?.to === i && last.tag === tag) last.to = i + 1;
      else parts.push({ tag: tag.toLowerCase(), from: i, to: i + 1 });
    });
    const foods = parts.filter((p) => p.tag === 'f');
    if (!foods.length) return [];
    const held = foods.map(() => ({}) as Partial<Record<'n' | 'u' | 's', Part>>);
    // An amount is its number, measure and size together ("1 small katori"), and belongs as a whole to the food before or after it.
    const groups: { parts: Part[]; back: number }[] = [];
    const sign = (from: number, to: number) => tokens.slice(from, to).some((t) => !/[\p{L}\p{N}]/u.test(t.text));
    for (const p of parts) {
      if (p.tag !== 'n' && p.tag !== 'u' && p.tag !== 's') continue;
      let g = groups[groups.length - 1];
      const last = g?.parts[g.parts.length - 1];
      if (!g || g.parts.some((x) => x.tag === p.tag) || parts.some((x) => (x.tag === 'f' || x.tag === 'x') && x.from >= last!.to && x.to <= p.from) || sign(last!.to, p.from)) groups.push((g = { parts: [], back: 0 }));
      g.parts.push(p);
      for (let i = p.from; i < p.to; i++) g.back += back[i]![1]! - back[i]![0]!;
    }
    for (const g of groups) {
      const [from, to] = [g.parts[0]!.from, g.parts[g.parts.length - 1]!.to];
      const after = foods.findIndex((f) => f.from >= to);
      const before = after < 0 ? foods.length - 1 : after - 1;
      Object.assign(g, { before, after, over: { before: before >= 0 && sign(foods[before]!.to, from), after: after >= 0 && sign(to, foods[after]!.from) } });
    }
    // All at once, so that one food's second number goes to the food that has none: what was read of each amount, against a food with
    // two of a kind, and against a comma or the like between the two.
    type Placed = (typeof groups)[number] & { before: number; after: number; over: { before: boolean; after: boolean } };
    let ways: { cost: number; at: number[]; held: Set<string> }[] = [{ cost: 0, at: [], held: new Set() }];
    for (const g of groups as Placed[]) {
      const next: typeof ways = [];
      for (const w of ways)
        for (const [f, cost] of [[g.before, Math.max(0, -g.back) + (g.over.before ? AGAINST : 0)], [g.after, Math.max(0, g.back) + (g.over.after ? AGAINST : 0)]] as const) {
          if (f < 0) continue;
          const mine = g.parts.map((p) => `${f}${p.tag}`);
          next.push({ cost: w.cost + cost + mine.filter((k) => w.held.has(k)).length * AGAINST, at: [...w.at, f], held: new Set([...w.held, ...mine]) });
        }
      ways = next.sort((a, b) => a.cost - b.cost).slice(0, WAYS);
    }
    groups.forEach((g, k) => {
      const f = ways[0]!.at[k]!;
      for (const p of g.parts) held[f]![p.tag as 'n' | 'u' | 's'] ??= p;
    });
    return foods.map((f, i) => {
      const { n, u, s } = held[i]!;
      const value = n && model.values[best(values, n)]!;
      const digits = n ? digitsIn(tokens.slice(n.from, n.to).map((t) => t.text)) : null;
      const fraction = !!n && tokens.slice(n.from, n.to).some((t) => t.text === '/' || t.text === '\u2044');
      const amount = !n ? null : value === 'digits' || !value || (fraction && digits) ? digits : Number(value);
      const all = [f, n, u, s].filter((p): p is Part => !!p);
      const [from, to] = [Math.min(...all.map((p) => p.from)), Math.max(...all.map((p) => p.to))];
      return {
        food: text.slice(tokens[f.from]!.at, tokens[f.to - 1]!.end),
        amount: amount && amount > 0 ? amount : null,
        unit: u ? model.units[best(units, u)]! : null,
        size: s ? (model.sizes[best(sizes, s)]! as SaidSize) : null,
        words: text.slice(tokens[from]!.at, tokens[to - 1]!.end),
      };
    });
  }
}
