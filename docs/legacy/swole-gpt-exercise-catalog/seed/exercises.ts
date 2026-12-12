import { z } from "zod";
import { exerciseCatalogItemSchema } from "@swole-gpt/domain";
import document from "./catalog/exercises-seed.json" with { type: "json" };

const seedDocumentSchema = z.object({
  exerciseCount: z.number().int().positive(),
  exercises: z.array(exerciseCatalogItemSchema).min(1),
});

const parsed = seedDocumentSchema.parse(document);
if (parsed.exercises.length !== parsed.exerciseCount) {
  throw new Error(
    `exercises-seed count ${parsed.exerciseCount} != ${parsed.exercises.length}`,
  );
}

export const SEED_EXERCISES = parsed.exercises;
