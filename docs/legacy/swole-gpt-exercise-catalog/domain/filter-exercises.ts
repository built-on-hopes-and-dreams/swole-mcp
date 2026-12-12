import {
  MUSCLE_TOP_LEVEL_GROUP_IDS,
  isMuscleGroupId,
  leavesOfGroup,
  leavesOfShareSlug,
  muscleSlugLabel,
} from "../muscles/slugs";
import type {
  ExerciseCatalogItem,
  ExerciseCatalogQuery,
  ExerciseFilterDefinition,
} from "./types";

function itemFilterValues(
  item: ExerciseCatalogItem,
  key: string,
): string[] | null {
  switch (key) {
    case "muscles":
      return item.muscles.map((entry) => entry.slug);
    case "categories":
      return item.categories;
    case "equipment":
      return item.equipment;
    default:
      return null;
  }
}

function muscleFilterMatches(
  itemSlugs: readonly string[],
  selected: string,
): boolean {
  const selectedLeaves = new Set(
    isMuscleGroupId(selected)
      ? leavesOfGroup(selected)
      : leavesOfShareSlug(selected),
  );
  if (selectedLeaves.size === 0) {
    return itemSlugs.includes(selected);
  }
  return itemSlugs.some((slug) => {
    if (slug === selected) {
      return true;
    }
    return leavesOfShareSlug(slug).some((leaf) => selectedLeaves.has(leaf));
  });
}

/** Chip groups: OR within a group, AND across groups. Unknown keys are ignored. */
export function exerciseMatchesFilters(
  item: ExerciseCatalogItem,
  filters: Record<string, string[]>,
): boolean {
  for (const [key, selected] of Object.entries(filters)) {
    if (selected.length === 0) {
      continue;
    }
    const values = itemFilterValues(item, key);
    if (values == null) {
      continue;
    }
    const hit =
      key === "muscles"
        ? selected.some((value) => muscleFilterMatches(values, value))
        : selected.some((value) => values.includes(value));
    if (!hit) {
      return false;
    }
  }
  return true;
}

/**
 * Catalogue chip filter. Text search is ranked on the API; this only applies
 * muscle / category / equipment chips.
 */
export function filterExercises(
  query: ExerciseCatalogQuery,
  items: readonly ExerciseCatalogItem[],
): ExerciseCatalogItem[] {
  return items.filter((item) => exerciseMatchesFilters(item, query.filters));
}

function uniqueSorted(values: string[]): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

function toOptions(values: string[]): { value: string; label: string }[] {
  return values.map((value) => ({
    value,
    label: value
      .split(/[\s-]+/)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" "),
  }));
}

function muscleOptions(): { value: string; label: string }[] {
  return MUSCLE_TOP_LEVEL_GROUP_IDS.map((id) => ({
    value: id,
    label: muscleSlugLabel(id),
  }));
}

export function buildFilterDefinitions(
  items: readonly ExerciseCatalogItem[],
): ExerciseFilterDefinition[] {
  return [
    {
      key: "muscles",
      label: "Muscle",
      mode: "multi",
      options: muscleOptions(),
    },
    {
      key: "categories",
      label: "Category",
      mode: "multi",
      options: toOptions(
        uniqueSorted(items.flatMap((item) => item.categories)),
      ),
    },
    {
      key: "equipment",
      label: "Equipment",
      mode: "multi",
      options: toOptions(
        uniqueSorted(items.flatMap((item) => item.equipment)),
      ),
    },
  ];
}
