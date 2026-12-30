/**
 * What each muscle looks like (ADR 0067): resting muscles in the theme's own grey, worked ones towards
 * its accent, stronger the more of the work they took (the same rule as the muscle bars and the
 * calendar's days). Each half of the body has its own strength, so a side that did more shows (ADR 0068).
 * While something is chosen, it is lit and everything else is seen through.
 */
import { NO_WORK, leavesOfGroup, type MuscleSlug, type SideWork, type ThemeTokens } from '@swole/shared';
import { restingBody } from '../../theme/restingBody';
import type { Chosen } from './selection';

export interface BodyPalette {
  rest: string;
  worked: string;
  lit: string;
  /** The light its edges catch. */
  rim: string;
}

export const paletteOf = (t: ThemeTokens): BodyPalette => ({ rest: restingBody(t), worked: t.colors.accent, lit: t.colors.ink, rim: t.colors.light });

/** How solid a muscle is while another is chosen. */
const SEEN_THROUGH = 0.34;
/** The least colour a worked muscle gets, so the lightest work still reads as work. */
const FAINTEST = 0.28;

/** 0 for a muscle at rest, up to 1 for the one worked most. */
export function heatOf(value: number, most: number): number {
  return value > 0 && most > 0 ? FAINTEST + (1 - FAINTEST) * Math.min(1, value / most) ** 0.7 : 0;
}

export const slugsOf = (c: Chosen): ReadonlySet<MuscleSlug> => new Set(c.kind === 'muscle' ? [c.slug] : leavesOfGroup(c.id));

/** The renderer's table for `slugs` (the mesh's order): each half's strength, how solid, and whether it is chosen. */
export function bodyLooks(slugs: readonly MuscleSlug[], work: ReadonlyMap<MuscleSlug, SideWork>, chosen: Chosen | null): Float32Array {
  const most = Math.max(0, ...[...work.values()].flatMap((w) => [w.left, w.right]));
  const on = chosen ? slugsOf(chosen) : null;
  const looks = new Float32Array(slugs.length * 4);
  slugs.forEach((slug, i) => {
    const w = work.get(slug) ?? NO_WORK;
    const isOn = on?.has(slug) ?? false;
    looks.set([heatOf(w.left, most), heatOf(w.right, most), !on || isOn ? 1 : SEEN_THROUGH, isOn ? 1 : 0], i * 4);
  });
  return looks;
}

/** The colours the renderer mixes them from. */
export const inkOf = (p: BodyPalette) => ({ rest: rgbOf(p.rest), worked: rgbOf(p.worked), lit: rgbOf(p.lit), rim: rgbOf(p.rim) });
const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
