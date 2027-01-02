/**
 * What a tap on the body chooses (ADR 0067). The first tap takes the whole group (Calves); a tap on a
 * chosen group takes the muscle under the finger (a group of one muscle is that muscle from the first tap); more taps in the same place go deeper, through the
 * muscles behind it, and come round to the front one again. A tap on another group starts there, and a
 * tap beside the body clears. `layers` is what the last tap went through, nearest first: the screen
 * lists it, so a muscle no finger can reach (it lies under another) is one tap away.
 */
import { leavesOfGroup, topLevelGroupIdOf, type MuscleSlug } from '@swole/shared';

export type Chosen = { kind: 'group'; id: string } | { kind: 'muscle'; slug: MuscleSlug };
export type Spot = readonly [number, number, number];

export interface Selection {
  chosen: Chosen;
  layers: readonly MuscleSlug[];
  /** Where on the body the finger landed; null for one chosen in a list. */
  spot: Spot | null;
}

export const groupOf = (c: Chosen): string => (c.kind === 'group' ? c.id : topLevelGroupIdOf(c.slug));

/** A group as a choice: of one muscle, it is that muscle. */
export function wholeOf(group: string): Chosen {
  const [only, ...more] = leavesOfGroup(group);
  return only && !more.length ? { kind: 'muscle', slug: only } : { kind: 'group', id: group };
}

/** A group chosen by its name, with its muscles to go through. */
export const named = (group: string): Selection => ({ chosen: wholeOf(group), layers: leavesOfGroup(group), spot: null });

/** One tap: the muscles under the finger (nearest first) and where it met the first; null beside the body. */
export type Tap = { through: readonly MuscleSlug[]; spot: Spot } | null;

/**
 * The selection after `tap`. `wobble`: how far apart, on the body, two taps can land and still be the
 * same place (fingers don't repeat to the pixel).
 */
export function tapped(before: Selection | null, tap: Tap, wobble: number): Selection | null {
  if (!tap || !tap.through.length) return null;
  const { through, spot } = tap;
  const front = through[0]!;
  const group = topLevelGroupIdOf(front);
  const was = before?.spot;
  if (before?.chosen.kind === 'muscle' && was && Math.hypot(...spot.map((n, k) => n - was[k]!)) <= wobble) {
    // The pile stays the one of the tap that opened it, so every layer comes up once before the first again.
    const { layers, chosen } = before;
    return { ...before, chosen: { kind: 'muscle', slug: layers[(layers.indexOf(chosen.slug) + 1) % layers.length]! } };
  }
  if (before && groupOf(before.chosen) === group) return { chosen: { kind: 'muscle', slug: front }, layers: through, spot };
  return { chosen: wholeOf(group), layers: through, spot };
}
