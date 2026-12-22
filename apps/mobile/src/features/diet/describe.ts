/**
 * Describe it in words (lifestyle D-5, 2.5 layer 3): the on-device assistant (ADR 0027) splits a
 * sentence into foods with amounts under the Describe job's JSON schema; each food is then searched
 * on the phone by words and by meaning (layers 1 and 2, the same search and meaning index as Log food)
 * and becomes a draft entry for the user to check. The model never gives
 * values: every number logged comes from the catalogue. RN-free.
 */
import { ASSISTANT_MIN_MEMORY_BYTES, DIET, HOUSEHOLD_MEASURES, foodDescriptionAnswerSchema, foodDescriptionJsonSchema, foodDescriptionMessages, foodOwner, readAnswer, type FoodDescriptionAnswer } from '@swole/shared';
import type { Engine } from '../../data/engine';
import type { FoodMeaningSource } from '../../data/foodMeaning';
import type { Assistant } from '../exercises/assistant';
import type { FoodBrief } from './lists';
import { findFoods } from './search';

export interface DescribeDraft {
  key: string;
  /** What the sentence said, as the assistant read it. */
  said: { query: string; amount: number; unit: string };
  matches: FoodBrief[];
  /** The match picked (index into matches), or null when nothing matched. */
  pick: number | null;
  /** How much of the picked food: a portion and a count, or (portion null) an amount of its basis unit. */
  portion: { id: string; label: string; basisAmount: number } | null;
  quantity: number;
  /** The amount was read for a measure the food has no portion for: the user should check it. */
  check: boolean;
}

/** Whether this phone can run the assistant (D-5: on phones below its memory floor Describe is not offered). */
export const describeOffered = (totalMemory: number | null): boolean => totalMemory != null && totalMemory >= ASSISTANT_MIN_MEMORY_BYTES;

/**
 * The amount for a match: the food's portion for the measure said, grams or millilitres as said, else
 * its first portion. Grams or millilitres said against a food of another basis (150 g of a food kept
 * per unit, 200 ml of one kept per 100 g) can't be converted: the draft starts at one portion (else the
 * basis amount) and asks to be checked, never at the said number of portions.
 */
export function amountFor(engine: Engine, food: FoodBrief, said: { amount: number; unit: string }): { portion: DescribeDraft['portion']; quantity: number; check: boolean } {
  if ((said.unit === 'g' && food.basisUnit === 'g') || (said.unit === 'ml' && food.basisUnit === 'ml')) return { portion: null, quantity: said.amount, check: false };
  const full = engine.aggregate('food', { id: food.id }, { owner: foodOwner(engine.owner, food.id) })?.value;
  const portions = full?.portions ?? [];
  const as = (x: { id: string; label: string; basisAmount: number }) => ({ id: x.id, label: x.label, basisAmount: x.basisAmount });
  if (said.unit === 'g' || said.unit === 'ml') return portions[0] ? { portion: as(portions[0]), quantity: 1, check: true } : { portion: null, quantity: food.basisAmount, check: true };
  const label = HOUSEHOLD_MEASURES.find((m) => m.id === said.unit)?.label.toLowerCase();
  const p = portions.find((x) => x.measureId === said.unit) ?? (label ? portions.find((x) => x.label.toLowerCase().startsWith(label)) : undefined) ?? (said.unit === 'piece' ? portions.find((x) => x.measureId === 'piece') : undefined);
  if (p) return { portion: as(p), quantity: said.amount, check: false };
  if (portions[0]) return { portion: as(portions[0]), quantity: said.amount, check: true };
  return { portion: null, quantity: food.basisAmount * said.amount, check: true };
}

/** What Add all logs: drafts with a match and an amount, except those still to be checked (the user sets their amount first). */
export const readyDrafts = (drafts: readonly DescribeDraft[]) => drafts.filter((d) => d.pick != null && d.quantity > 0 && !d.check);

/**
 * Draft entries for the assistant's answer, each searched on the phone by words and, through
 * `meaning` (the phone's model once it agreed with the shipped vectors, else null: words alone), by
 * meaning, exactly as Log food searches: an item whose meaning lookup failed is searched by words
 * alone, never failing the answer.
 */
export async function draftsFor(engine: Engine, answer: FoodDescriptionAnswer, today: string, meaning: FoodMeaningSource | null): Promise<DescribeDraft[]> {
  const out: DescribeDraft[] = [];
  for (const [i, it] of answer.items.entries()) {
    const near = meaning ? await meaning.nearest(it.query) : null;
    const matches = findFoods(engine, it.query, today, DIET.describeMatches, near ?? undefined);
    const first = matches[0];
    const a = first ? amountFor(engine, first, it) : { portion: null, quantity: it.amount, check: true };
    out.push({ key: `d${i}`, said: it, matches, pick: first ? 0 : null, ...a });
  }
  return out;
}

/** Asks the assistant; null when its answer fails the schema (the screen says so and keeps the text). */
export async function describe(assistant: Assistant, text: string, signal?: AbortSignal): Promise<FoodDescriptionAnswer | null> {
  const raw = await assistant.generate(foodDescriptionMessages(text), foodDescriptionJsonSchema, signal);
  return readAnswer(foodDescriptionAnswerSchema, raw);
}
