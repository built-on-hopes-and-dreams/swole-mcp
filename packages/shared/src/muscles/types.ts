import { z } from "zod";
import {
  muscleLeafSlugSchema,
  muscleShareSlugSchema,
  type MuscleSlug,
} from "./slugs.ts";

export const muscleSlugSchema = muscleLeafSlugSchema;

export const muscleShareSchema = z.object({
  slug: muscleShareSlugSchema,
  share: z.number().gt(0).lte(1),
});
export type MuscleShare = z.infer<typeof muscleShareSchema>;

const SHARE_SUM_TOLERANCE = 0.001;

export const muscleAllocationSchema = z
  .array(muscleShareSchema)
  .superRefine((shares, ctx) => {
    if (shares.length === 0) {
      return;
    }
    const seen = new Set<string>();
    let sum = 0;
    for (const [index, share] of shares.entries()) {
      if (seen.has(share.slug)) {
        ctx.addIssue({
          code: "custom",
          message: `duplicate muscle slug ${share.slug}`,
          path: [index, "slug"],
        });
      }
      seen.add(share.slug);
      sum += share.share;
    }
    if (Math.abs(sum - 1) > SHARE_SUM_TOLERANCE) {
      ctx.addIssue({
        code: "custom",
        message: `muscle shares must sum to 1 (got ${sum})`,
        path: [],
      });
    }
  });
export type MuscleAllocation = z.infer<typeof muscleAllocationSchema>;

export type MuscleCatalogLookup = {
  muscles: MuscleAllocation;
  loadFraction?: number;
};

export type MuscleRaw = Record<MuscleSlug, number>;
export type MuscleImpact = Record<MuscleSlug, number>;
export type MuscleRedness = Record<MuscleSlug, number>;

export type MuscleImpactResult = {
  raw: MuscleRaw;
  impact: MuscleImpact;
};
