import type { ExerciseFacts, MetricId, MuscleShare, SetTypeId, SetValues } from '@swole/shared';

/** What the workout screens need from an exercise. The real catalog query must return this shape. */
export interface CatalogExercise extends ExerciseFacts {
  id: string;
  name: string;
  equipment: readonly string[];
  /** Set columns, in display order. */
  metrics: readonly MetricId[];
  /** Structural set types from the catalog (warm-up, main, left/right, cool-down). */
  setTypes: readonly SetTypeId[];
  /** Pre-filled values for a new set (SI). */
  defaults: SetValues;
  defaultSetCount: number;
  muscles: readonly MuscleShare[];
  /** How to do it (from the catalog source). */
  description?: string;
  /** Demo photo (catalog source hotlink; mirror to Storage before launch). */
  imageUrl?: string;
}
