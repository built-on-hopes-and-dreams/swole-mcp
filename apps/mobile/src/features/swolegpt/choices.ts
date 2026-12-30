import type { SwoleGptReview, SwoleGptSave } from '@swole/shared';

export type Both = 'both' | 'swole';
/** What they chose so far. Nothing is chosen for them; an offer is a switch, off until they turn it on. */
export interface Choices {
  overlaps: Record<string, Both>;
  foodDays: Record<string, Both>;
  offers: readonly string[];
  countAll: boolean | null;
}
export const NOTHING_CHOSEN: Choices = { overlaps: {}, foodDays: {}, offers: [], countAll: null };

/** The first choice still open, in words; null when it can be saved. */
export function unsettled(r: SwoleGptReview, c: Choices): string | null {
  if (r.overlaps.some((o) => !c.overlaps[o.id])) return 'Choose for each workout in both apps';
  if (r.foodDays.some((d) => !c.foodDays[d.day])) return 'Choose for each day with food in both apps';
  if (!r.countsAll && c.countAll === null) return 'Choose whether warm-ups count';
  return null;
}

/** The save of a settled review: the choices that are still asked for, since Swole may have changed while they chose. */
export const saveOf = (r: SwoleGptReview, c: Choices): SwoleGptSave => ({
  review: r.id,
  overlaps: Object.fromEntries(r.overlaps.map((o) => [o.id, c.overlaps[o.id]!])),
  foodDays: Object.fromEntries(r.foodDays.map((d) => [d.day, c.foodDays[d.day]!])),
  offers: r.offers.filter((o) => o.rule && c.offers.includes(o.id)).map((o) => o.id),
  countAll: r.countsAll || c.countAll === true,
});

/** An offer switched on or off. An exercise has one rule, so another of the same exercise goes off. */
export function withOffer(r: SwoleGptReview, on: readonly string[], id: string): string[] {
  if (on.includes(id)) return on.filter((x) => x !== id);
  const exercise = (x: string) => r.offers.find((o) => o.id === x)?.exerciseId;
  return [...on.filter((x) => exercise(x) !== exercise(id)), id];
}
