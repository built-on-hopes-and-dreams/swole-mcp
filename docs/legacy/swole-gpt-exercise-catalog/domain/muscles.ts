import type { ExerciseCatalogItem } from "./types";
import { isMuscleSlug, type MuscleSlug } from "../muscles/slugs";

export function muscleSlugsOf(item: ExerciseCatalogItem): MuscleSlug[] {
  return item.muscles
    .map((entry) => entry.slug)
    .filter((slug): slug is MuscleSlug => isMuscleSlug(slug));
}
