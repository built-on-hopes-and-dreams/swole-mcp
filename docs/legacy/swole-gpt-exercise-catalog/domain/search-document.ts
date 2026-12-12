import { muscleSlugLabel } from "../muscles/slugs";
import { movementPatternDescription } from "./movement-pattern";
import type { ExerciseCatalogItem } from "./types";

/** MiniLM was trained near 128–256 tokens; keep the blob in that range. */
export const EXERCISE_SEARCH_DOCUMENT_MAX_CHARS = 1200;

function muscleLabels(item: ExerciseCatalogItem): string[] {
  return item.muscles.map((entry) => muscleSlugLabel(entry.slug));
}

/** Name-first text used to embed a catalogue row. */
export function exerciseSearchDocument(item: ExerciseCatalogItem): string {
  const aliases = (item.aliases ?? []).filter((alias) => alias.trim() !== "");
  const muscles = muscleLabels(item);
  const movement = movementPatternDescription(item.movementPattern);
  const parts = [
    item.name.trim(),
    aliases.length > 0 ? aliases.join(", ") : "",
    movement != null ? `Movement: ${movement}` : "",
    muscles.length > 0 ? `Muscles: ${muscles.join(", ")}` : "",
    item.equipment.length > 0
      ? `Equipment: ${item.equipment.join(", ")}`
      : "",
    item.categories.length > 0
      ? `Category: ${item.categories.join(", ")}`
      : "",
    item.description?.trim() ?? "",
  ].filter((part) => part !== "");

  const text = parts.join(". ");
  if (text.length <= EXERCISE_SEARCH_DOCUMENT_MAX_CHARS) {
    return text;
  }
  return text.slice(0, EXERCISE_SEARCH_DOCUMENT_MAX_CHARS);
}

export function exerciseLexicalFields(item: ExerciseCatalogItem): {
  name: string;
  aliases: string[];
  rest: string;
} {
  return {
    name: item.name.trim().toLowerCase(),
    aliases: (item.aliases ?? []).map((alias) => alias.trim().toLowerCase()),
    rest: [...muscleLabels(item), ...item.equipment, ...item.categories]
      .join(" ")
      .toLowerCase(),
  };
}
