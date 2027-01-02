/**
 * What each muscle looks like (ADR 0067): resting muscles in the theme's own grey, worked ones towards
 * its accent, stronger the more of the work they took (the same rule as the muscle bars and the
 * calendar's days). Each half of the body has its own strength, so a side that did more shows (ADR 0068).
 * Where the body shows a trend (ADR 0122) a muscle goes from `low` over `mid` to `high` instead, and only one with no trend is grey.
 * While something is chosen, it is lit and everything else is seen through.
 */
import { NO_WORK, TREND_COLORS, leavesOfGroup, type MuscleSlug, type SideWork, type ThemeTokens } from '@swole/shared';
import { restingBody } from '../../theme/restingBody';
import type { Chosen } from './selection';

/** What the colours stand for: how much of the work, or which way a muscle's strength goes. */
export type BodyScale = 'work' | 'trend';

export interface BodyPalette {
  rest: string;
  worked: string;
  mid: string;
  high: string;
  lit: string;
  /** The light its edges catch. */
  rim: string;
}

export const paletteOf = (t: ThemeTokens, scale: BodyScale = 'work'): BodyPalette => ({
  rest: restingBody(t),
  ...(scale === 'work' ? { worked: t.colors.accent, mid: t.colors.accent, high: t.colors.accent } : { worked: TREND_COLORS[t.scheme].down, mid: TREND_COLORS[t.scheme].level, high: TREND_COLORS[t.scheme].up }),
  lit: t.colors.ink,
  rim: t.colors.light,
});

/** A trend's place on the body's scale: `up` is the chance that it goes up (0–1); null, no trend, is grey. */
export const trendHeat = (up: number | null): number => (up === null ? 0 : 1 + up);

/** The colour of a trend off the body, the same as on it. */
export function trendColor(t: ThemeTokens, up: number): string {
  const { worked, mid, high } = paletteOf(t, 'trend');
  const [a, b, by] = up < 0.5 ? [worked, mid, up * 2] : [mid, high, up * 2 - 1];
  const to = rgbOf(b);
  return `#${rgbOf(a).map((v, i) => Math.round((v + (to[i]! - v) * by) * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** How solid a muscle is while another is chosen. */
const SEEN_THROUGH = 0.34;
/** The least colour a worked muscle gets, so the lightest work still reads as work. */
const FAINTEST = 0.28;

/** 0 for a muscle at rest, up to 1 for the one worked most. */
export function heatOf(value: number, most: number): number {
  return value > 0 && most > 0 ? FAINTEST + (1 - FAINTEST) * Math.min(1, value / most) ** 0.7 : 0;
}

export const slugsOf = (c: Chosen): ReadonlySet<MuscleSlug> => new Set(c.kind === 'muscle' ? [c.slug] : leavesOfGroup(c.id));

/** The renderer's table for `slugs` (the mesh's order): each half's strength, how solid, and whether it is chosen. A trend's values are `trendHeat`'s own, and keep their colour when chosen: it is what the choice is about. */
export function bodyLooks(slugs: readonly MuscleSlug[], work: ReadonlyMap<MuscleSlug, SideWork>, chosen: Chosen | null, scale: BodyScale = 'work'): Float32Array {
  const most = Math.max(0, ...[...work.values()].flatMap((w) => [w.left, w.right]));
  const on = chosen ? slugsOf(chosen) : null;
  const looks = new Float32Array(slugs.length * 4);
  slugs.forEach((slug, i) => {
    const w = work.get(slug) ?? NO_WORK;
    const isOn = on?.has(slug) ?? false;
    const heat = (v: number) => (scale === 'trend' ? v : heatOf(v, most));
    looks.set([heat(w.left), heat(w.right), !on || isOn ? 1 : SEEN_THROUGH, isOn && scale === 'work' ? 1 : 0], i * 4);
  });
  return looks;
}

/** The colours the renderer mixes them from. */
export const inkOf = (p: BodyPalette) => ({ rest: rgbOf(p.rest), worked: rgbOf(p.worked), mid: rgbOf(p.mid), high: rgbOf(p.high), lit: rgbOf(p.lit), rim: rgbOf(p.rim) });
const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
