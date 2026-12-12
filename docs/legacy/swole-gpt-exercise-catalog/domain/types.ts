import { z } from "zod";
import { metricDefSchema, setValuesSchema } from "../metrics/types";
import { muscleAllocationSchema } from "../muscles/types";
import { draftOf, recordOf, type DraftRecord } from "../resource/draft";
import { forkedFromSchema } from "../resource/forked-from";
import { setTypeIdSchema } from "../set-types/types";
import { movementPatternSchema } from "./movement-pattern";

/**
 * Backend-ready catalogue entry. Active workout instances keep a separate
 * exercise id and optional catalogExerciseId reference.
 */
export const exerciseCatalogItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  aliases: z.array(z.string()).optional(),
  muscles: muscleAllocationSchema,
  /** Cited fraction of body mass counted as supported load. May sit on WEIGHT_REPS. */
  loadFraction: z.number().gt(0).lte(1).optional(),
  categories: z.array(z.string()),
  equipment: z.array(z.string()),
  /** Which joint moves and how; "other" when no pattern fits. */
  movementPattern: movementPatternSchema,
  metrics: z.array(metricDefSchema),
  setTypes: z.array(setTypeIdSchema),
  defaultSetCount: z.number(),
  defaultValues: setValuesSchema.optional(),
  description: z.string().optional(),
  /** Remote image for about/details; swap for CDN later. */
  imageUrl: z.string().optional(),
  sources: z.array(z.string().min(1)).optional(),
  /** Set on an exercise copied from another user's, so it is shown as a fork; absent on the rest. */
  forkedFrom: forkedFromSchema.optional(),
  /** True on an exercise a user made (or copied) for themselves, which they can edit; absent on the shared catalogue. */
  custom: z.literal(true).optional(),
  /** When a user's own exercise was last saved (epoch ms); absent on the shared catalogue. */
  updatedAt: z.number().optional(),
});
export type ExerciseCatalogItem = z.infer<typeof exerciseCatalogItemSchema>;

/** A saved draft of a user's own exercise: a name is all it needs. */
export const exerciseDraftRecordSchema = draftOf(exerciseCatalogItemSchema, {
  name: "name",
  required: ["id"],
});
export type ExerciseDraftRecord = DraftRecord<ExerciseCatalogItem, "id" | "name">;

export const exerciseRecordSchema = recordOf(
  exerciseDraftRecordSchema,
  exerciseCatalogItemSchema,
);
export type ExerciseRecord = ExerciseCatalogItem | ExerciseDraftRecord;

export const exerciseFilterOptionSchema = z.object({
  value: z.string(),
  label: z.string(),
});
export type ExerciseFilterOption = z.infer<typeof exerciseFilterOptionSchema>;

export const exerciseFilterDefinitionSchema = z.object({
  key: z.string(),
  label: z.string(),
  mode: z.enum(["single", "multi"]),
  options: z.array(exerciseFilterOptionSchema),
});
export type ExerciseFilterDefinition = z.infer<
  typeof exerciseFilterDefinitionSchema
>;

export const exerciseCatalogQuerySchema = z.object({
  search: z.string(),
  filters: z.record(z.string(), z.array(z.string())),
});
export type ExerciseCatalogQuery = z.infer<typeof exerciseCatalogQuerySchema>;
