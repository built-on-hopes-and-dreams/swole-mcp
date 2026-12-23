/**
 * What each muscle looks like (ADR 0067): resting muscles in the theme's own grey, worked ones towards
 * its accent, stronger the more of the work they took (the same rule as the muscle bars and the
 * calendar's days). While something is chosen, it is lit and everything else is seen through.
 */
import { leavesOfGroup, mixColor, type MuscleSlug, type ThemeTokens } from '@swole/shared';
import type { Chosen } from './selection';

export interface BodyPalette {
  rest: string;
  worked: string;
  lit: string;
}

export const paletteOf = (t: ThemeTokens): BodyPalette => ({ rest: mixColor(t.colors.raised, t.colors.inkMuted, 0.42), worked: t.colors.accent, lit: t.colors.ink });

/** How solid a muscle is while another is chosen. */
const SEEN_THROUGH = 0.34;
/** The least colour a worked muscle gets, so the lightest work still reads as work. */
const FAINTEST = 0.28;

/** 0 for a muscle at rest, up to 1 for the one worked most. */
export function heatOf(value: number, most: number): number {
  return value > 0 && most > 0 ? FAINTEST + (1 - FAINTEST) * Math.min(1, value / most) ** 0.7 : 0;
}

const numbers = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

export const slugsOf = (c: Chosen): ReadonlySet<MuscleSlug> => new Set(c.kind === 'muscle' ? [c.slug] : leavesOfGroup(c.id));

/** The renderer's two tables for `slugs` (the mesh's order). */
export function bodyLooks(slugs: readonly MuscleSlug[], work: ReadonlyMap<MuscleSlug, number>, chosen: Chosen | null, palette: BodyPalette): { looks: Float32Array; lit: Float32Array } {
  const most = Math.max(0, ...work.values());
  const on = chosen ? slugsOf(chosen) : null;
  const looks = new Float32Array(slugs.length * 4);
  const lit = new Float32Array(slugs.length);
  slugs.forEach((slug, i) => {
    const color = mixColor(palette.rest, palette.worked, heatOf(work.get(slug) ?? 0, most));
    const isOn = on?.has(slug) ?? false;
    looks.set([...numbers(isOn ? mixColor(color, palette.lit, 0.3) : color), !on || isOn ? 1 : SEEN_THROUGH], i * 4);
    lit[i] = isOn ? 1 : 0;
  });
  return { looks, lit };
}

export const rgbOf = (hex: string) => numbers(hex) as [number, number, number];
