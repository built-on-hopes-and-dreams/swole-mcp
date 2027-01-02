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
    for (const c of ch.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')) {
      for (let k = 0; k < c.length; k++) from.push(at);
      plain += c;
    }
    at += ch.length;
  }
  from.push(text.length);
  return [...plain.matchAll(/\p{Nd}+(?:\.\p{Nd}+)?|[\p{L}\p{M}]+|[^\p{L}\p{M}\p{N}\s_]/gu)].map((m) => ({ text: m[0], at: from[m.index]!, end: from[m.index + m[0].length - 1]! + 1 }));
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
    const tokens = tokensOf(text).slice(0, model.words);
    if (!tokens.length) return [];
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
    // Each amount goes to the food before or after it, whichever it was read to belong to; the surest first, and no food gets two.
    const wishes = parts
      .filter((p) => p.tag === 'n' || p.tag === 'u' || p.tag === 's')
      .map((p) => {
        let sum = 0;
        for (let i = p.from; i < p.to; i++) sum += back[i]![1]! - back[i]![0]!;
        const after = foods.findIndex((f) => f.from >= p.to);
        const before = after < 0 ? foods.length - 1 : after - 1;
        return { p, sure: Math.abs(sum), order: (sum > 0 ? [before, after] : [after, before]).filter((f) => f >= 0) };
      })
      .sort((a, b) => b.sure - a.sure);
    for (const w of wishes) {
      const k = w.p.tag as 'n' | 'u' | 's';
      const f = w.order.find((i) => !held[i]![k]);
      if (f !== undefined) held[f]![k] = w.p;
    }
    return foods.map((f, i) => {
      const { n, u, s } = held[i]!;
      const value = n && model.values[best(values, n)]!;
      const digits = n ? digitsIn(tokens.slice(n.from, n.to).map((t) => t.text)) : null;
      const amount = !n ? null : value === 'digits' || !value ? digits : Number(value);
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
  };
}
