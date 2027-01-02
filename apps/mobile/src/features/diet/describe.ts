/**
 * Describe it in words (lifestyle D-5, ADR 0121): a small reader that comes with the app says which foods a sentence names and what was
 * said about how much; each food is searched on the phone by what was meant (ADR 0118, as Log food does) and becomes a draft to
 * check. Nothing is made up: an amount nobody said is the food's usual one, and says so, and every value comes from the catalogue.
 * RN-free.
 */
import { DIET, createDescribeReader, type DescribeReader, type DescribeReaderModel, type SaidFood } from '@swole/shared';
import type { Engine } from '../../data/engine';
import type { FoodBrief } from './lists';
import { findFoods } from './search';
import { amountAmong, type Amount } from './servings';

let reader: DescribeReader | undefined;
/** Trained by scripts/search/train_describe.py. */
// eslint-disable-next-line @typescript-eslint/no-require-imports
export const describeReader = (): DescribeReader => (reader ??= createDescribeReader(require('./describe-reader.json') as DescribeReaderModel));

export interface DescribeDraft extends Amount {
  /** What was said, and which of several the same: a draft stays as the user set it while the rest of the sentence is typed. */
  key: string;
  said: SaidFood;
  matches: FoodBrief[];
  /** The match picked (index into matches), or null when nothing matched. */
  pick: number | null;
}

/** What Add logs: drafts with a match and an amount, except those still to be checked (the user sets their amount first). */
export const readyDrafts = (drafts: readonly DescribeDraft[]) => drafts.filter((d) => d.pick != null && d.quantity > 0 && d.from !== 'check');

/** How much of its food a draft is, in the food's basis unit. */
export const draftAmount = (d: Pick<DescribeDraft, 'portion' | 'quantity'>): number => Math.round((d.portion ? d.quantity * d.portion.basisAmount : d.quantity) * 100) / 100;

/** What log_food is sent for a draft: a portion the food lists, else the amount it comes to. */
export const draftItem = (d: DescribeDraft) => {
  const foodId = d.matches[d.pick!]!.id;
  return d.portion?.id ? { foodId, portionId: d.portion.id, quantity: d.quantity } : { foodId, amount: draftAmount(d) };
};

/** Draft entries for what was typed so far. `before`: the drafts on the screen and those the user changed, kept as they are where the same was said. */
export function draftsFor(engine: Engine, text: string, today: string, before: readonly DescribeDraft[] = [], read: DescribeReader = describeReader()): DescribeDraft[] {
  const was = new Map(before.map((d) => [d.key, d]));
  const found = new Map(before.map((d) => [d.said.food.toLowerCase(), d.matches]));
  const times = new Map<string, number>();
  return read(text).map((said) => {
    const words = said.words.toLowerCase();
    const n = (times.get(words) ?? 0) + 1;
    times.set(words, n);
    const key = `${words} ${n}`;
    const kept = was.get(key);
    if (kept) return kept;
    const matches = found.get(said.food.toLowerCase()) ?? findFoods(engine, said.food, today, DIET.describeMatches);
    const first = matches[0];
    return { key, said, matches, pick: first ? 0 : null, ...(first ? amountAmong(first, said, matches) : { portion: null, quantity: said.amount ?? 1, from: 'check' as const }) };
  });
}
