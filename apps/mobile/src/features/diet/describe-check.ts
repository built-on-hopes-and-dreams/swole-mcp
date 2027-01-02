/**
 * How well Describe reads (ADR 0121): sentences a large language model wrote and answered with the foods that are right and the grams a
 * dietitian would accept, kept out of training. `npm run describe:check` prints the result; a test holds it.
 */
import type { Engine } from '../../data/engine';
import { draftAmount, draftsFor, type DescribeDraft } from './describe';

export interface Meal {
  text: string;
  kind: string;
  items: { food: string; ok: string[]; grams: [low: number, high: number]; said: boolean }[];
}
export interface Judged {
  /** Every food, and no other. */
  foods: boolean;
  /** …each in an amount that is right. */
  amounts: boolean;
}
const idOf = (d: DescribeDraft) => (d.pick == null ? '' : d.matches[d.pick]!.id);

/** What was found against what was meant, in any order; `same`: whether two foods are the same thing in different tables. */
export function judge(meal: Meal, got: readonly { id: string; grams: number }[], same: (a: string, b: string) => boolean): Judged & { found: number; grams: number } {
  const left = [...got];
  let [found, grams] = [0, 0];
  for (const x of meal.items) {
    const k = left.findIndex((g) => x.ok.some((id) => same(id, g.id)));
    if (k < 0) continue;
    found++;
    const [g] = left.splice(k, 1);
    if (g!.grams >= x.grams[0] * 0.95 && g!.grams <= x.grams[1] * 1.05) grams++;
  }
  return { found, grams, foods: found === meal.items.length && !left.length, amounts: grams === meal.items.length && !left.length };
}
export const answersOf = (engine: Engine, text: string, today: string) => draftsFor(engine, text, today).map((d) => ({ id: idOf(d), grams: draftAmount(d), d }));
