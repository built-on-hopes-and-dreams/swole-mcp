import { colord } from "colord";
import {
  ABS_OBLIQUE_BLEND_SLUGS,
  MUSCLE_SLUGS,
  type MuscleRedness,
  type MuscleRoles,
  type MuscleSlug,
} from "@swole-gpt/domain/muscles";

export type MuscleFill = Record<MuscleSlug, string>;
export type MuscleRgba = Record<MuscleSlug, [number, number, number, number]>;

/** Keep in lockstep with MUSCLE_ALPHA / BLEND_SLUGS in scripts/z-anatomy/export-muscles.py. */
export const MUSCLE_MAP_3D_ALPHA = 0.4;
export const MUSCLE_MAP_3D_BLEND_SLUGS: ReadonlySet<MuscleSlug> =
  ABS_OBLIQUE_BLEND_SLUGS;

function restAlpha(slug: MuscleSlug): number {
  return MUSCLE_MAP_3D_BLEND_SLUGS.has(slug) ? MUSCLE_MAP_3D_ALPHA : 1;
}

function srgbToLinear(channel: number): number {
  const unit = channel / 255;
  return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
}

function mixRgb(idle: string, hot: string, amount: number): string {
  const from = colord(idle).toRgb();
  const to = colord(hot).toRgb();
  const t = Math.min(1, Math.max(0, amount));
  return colord({
    r: from.r + (to.r - from.r) * t,
    g: from.g + (to.g - from.g) * t,
    b: from.b + (to.b - from.b) * t,
  }).toRgbString();
}

export function fillsFromRedness(
  redness: MuscleRedness,
  idle: string,
  hot: string,
): MuscleFill {
  const fills = {} as MuscleFill;
  for (const slug of MUSCLE_SLUGS) {
    fills[slug] = mixRgb(idle, hot, redness[slug]);
  }
  return fills;
}

export function fillsFromRoles(
  roles: MuscleRoles,
  idle: string,
  primary: string,
  secondary: string,
): MuscleFill {
  const fills = {} as MuscleFill;
  for (const slug of MUSCLE_SLUGS) {
    const role = roles[slug];
    fills[slug] =
      role === "primary" ? primary : role === "secondary" ? secondary : idle;
  }
  return fills;
}

export type MuscleTrendTint =
  | "progressing"
  | "stalled"
  | "regressing"
  | "idle";
export type MuscleTrends = Record<MuscleSlug, MuscleTrendTint>;

export function fillsFromTrends(
  trends: MuscleTrends,
  idle: string,
  progressing: string,
  stalled: string,
  regressing: string,
): MuscleFill {
  const fills = {} as MuscleFill;
  for (const slug of MUSCLE_SLUGS) {
    const tint = trends[slug];
    fills[slug] =
      tint === "progressing"
        ? progressing
        : tint === "stalled"
          ? stalled
          : tint === "regressing"
            ? regressing
            : idle;
  }
  return fills;
}

export function rgbaFromFill(
  fill: string,
  alpha: number,
): [number, number, number, number] {
  const rgb = colord(fill).toRgb();
  return [srgbToLinear(rgb.r), srgbToLinear(rgb.g), srgbToLinear(rgb.b), alpha];
}

export function rgbaFromRedness(
  redness: MuscleRedness,
  idle: string,
  hot: string,
): MuscleRgba {
  const fills = fillsFromRedness(redness, idle, hot);
  const rgba = {} as MuscleRgba;
  for (const slug of MUSCLE_SLUGS) {
    rgba[slug] = rgbaFromFill(fills[slug], restAlpha(slug));
  }
  return rgba;
}

export function rgbaFromRoles(
  roles: MuscleRoles,
  idle: string,
  primary: string,
  secondary: string,
): MuscleRgba {
  const fills = fillsFromRoles(roles, idle, primary, secondary);
  const rgba = {} as MuscleRgba;
  for (const slug of MUSCLE_SLUGS) {
    rgba[slug] = rgbaFromFill(fills[slug], restAlpha(slug));
  }
  return rgba;
}

export function rgbaFromTrends(
  trends: MuscleTrends,
  idle: string,
  progressing: string,
  stalled: string,
  regressing: string,
): MuscleRgba {
  const fills = fillsFromTrends(
    trends,
    idle,
    progressing,
    stalled,
    regressing,
  );
  const rgba = {} as MuscleRgba;
  for (const slug of MUSCLE_SLUGS) {
    rgba[slug] = rgbaFromFill(fills[slug], restAlpha(slug));
  }
  return rgba;
}

export function rgbaFromSelected(
  selected: ReadonlySet<MuscleSlug>,
  idle: string,
  accent: string,
): MuscleRgba {
  const rgba = {} as MuscleRgba;
  for (const slug of MUSCLE_SLUGS) {
    rgba[slug] = rgbaFromFill(
      selected.has(slug) ? accent : idle,
      restAlpha(slug),
    );
  }
  return rgba;
}

/** Idle silhouette must contrast with card/canvas fills that use `surfaceCard`. */
export function muscleMapIdleColor(idle: string, contrast: string): string {
  const amount = colord(idle).isDark() ? 0.48 : 0.42;
  return mixRgb(idle, contrast, amount);
}
