import { allocationOfWeights, type MuscleWeights, weightsOfAllocation } from "../muscles/weights";
import type { MetricDef, SetValues } from "../metrics/types";
import type { SetTypeId } from "../set-types/types";
import { MOVEMENT_PATTERN_IDS, type MovementPattern } from "./movement-pattern";
import {
  BODYWEIGHT_REPS,
  CARDIO_METRICS,
  HOLD_METRICS,
  PLANK_METRICS,
  WEIGHT_REPS,
} from "./metric-presets";
import { exerciseCatalogItemSchema, type ExerciseCatalogItem, type ExerciseDraftRecord } from "./types";

/** What the shared catalogue's exercises use for equipment, so a custom one is found by the same filters. */
export const EQUIPMENT_OPTIONS: readonly string[] = [
  "bodyweight",
  "barbell",
  "dumbbell",
  "ez-bar",
  "kettlebell",
  "cable",
  "machine",
  "bands",
  "medicine-ball",
  "exercise-ball",
  "foam-roller",
  "bike",
  "treadmill",
  "stair-climber",
  "elliptical",
  "rower",
  "sled",
  "jump-rope",
  "other",
];

export const CATEGORY_OPTIONS: readonly string[] = [
  "strength",
  "compound",
  "isolation",
  "bodyweight",
  "isometric",
  "stretching",
  "plyometrics",
  "cardio",
  "powerlifting",
  "olympic",
  "strongman",
];

/** "ez-bar" as "Ez bar": a catalogue slug as words. */
export function slugWords(slug: string): string {
  const words = slug.replaceAll("-", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * What is counted in each set of a made exercise. The same combinations the
 * shared catalogue uses, so every screen that shows or logs sets already
 * handles them.
 */
export type CustomExerciseKind = {
  id: string;
  label: string;
  metrics: MetricDef[];
  /** A new set starts at these; null is left for the person to enter. */
  defaultValues: SetValues;
};

export const CUSTOM_EXERCISE_KINDS: readonly CustomExerciseKind[] = [
  { id: "weight-reps", label: "Weight and reps", metrics: WEIGHT_REPS, defaultValues: { weight: null, reps: 10 } },
  { id: "reps", label: "Reps only (bodyweight)", metrics: BODYWEIGHT_REPS, defaultValues: { reps: 10 } },
  { id: "hold", label: "Time (a hold)", metrics: HOLD_METRICS, defaultValues: { duration: 30 } },
  {
    id: "weighted-hold",
    label: "Time, optionally with weight",
    metrics: PLANK_METRICS,
    defaultValues: { weight: null, duration: 30 },
  },
  { id: "cardio", label: "Time and distance", metrics: CARDIO_METRICS, defaultValues: { duration: null, distance: null } },
];

export type CustomExerciseKindId = (typeof CUSTOM_EXERCISE_KINDS)[number]["id"];

function sameMetrics(left: readonly MetricDef[], right: readonly MetricDef[]): boolean {
  return (
    left.length === right.length &&
    left.every(
      (metric, i) =>
        metric.key === right[i]?.key &&
        metric.kind === right[i]?.kind &&
        (metric.optional ?? false) === (right[i]?.optional ?? false),
    )
  );
}

/** Which kind an exercise's metrics are, or null for a combination only the shared catalogue has. */
export function customExerciseKindOf(metrics: readonly MetricDef[]): CustomExerciseKind | null {
  return CUSTOM_EXERCISE_KINDS.find((kind) => sameMetrics(kind.metrics, metrics)) ?? null;
}

/** Set types a made exercise allows: the usual, and left and right for one that is done a side at a time. */
export function customExerciseSetTypes(unilateral: boolean): SetTypeId[] {
  return unilateral ? ["warmup", "main", "left", "right", "cooldown"] : ["warmup", "main", "cooldown"];
}

export const MAX_DEFAULT_SET_COUNT = 20;

/** An exercise as the person fills it in. */
export type CustomExerciseForm = {
  name: string;
  description: string;
  aliases: string[];
  equipment: string[];
  categories: string[];
  movementPattern: MovementPattern;
  kind: CustomExerciseKindId;
  /** Done a side at a time. */
  unilateral: boolean;
  defaultSetCount: number;
  muscles: MuscleWeights;
  /** Share of body mass moved, 0..1, for a bodyweight exercise; null when not given. */
  loadFraction: number | null;
};

export function blankCustomExerciseForm(): CustomExerciseForm {
  return {
    name: "",
    description: "",
    aliases: [],
    equipment: [],
    categories: [],
    movementPattern: "other",
    kind: "weight-reps",
    unilateral: false,
    defaultSetCount: 3,
    muscles: new Map(),
    loadFraction: null,
  };
}

/**
 * The form an existing made exercise, or a draft of one, is edited in. A draft
 * may lack any part but its name; what it lacks starts as it does on a new
 * exercise.
 */
export function formOfExercise(item: ExerciseCatalogItem | ExerciseDraftRecord): CustomExerciseForm {
  const blank = blankCustomExerciseForm();
  const kind = item.metrics == null ? null : customExerciseKindOf(item.metrics);
  return {
    name: item.name,
    description: item.description ?? "",
    aliases: item.aliases ?? [],
    equipment: item.equipment ?? [],
    categories: item.categories ?? [],
    movementPattern: item.movementPattern ?? blank.movementPattern,
    kind: (kind ?? CUSTOM_EXERCISE_KINDS[0]!).id,
    unilateral: (item.setTypes ?? []).some((type) => type === "left" || type === "right"),
    defaultSetCount: item.defaultSetCount ?? blank.defaultSetCount,
    muscles: weightsOfAllocation(item.muscles ?? []),
    loadFraction: item.loadFraction ?? null,
  };
}

function cleaned(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter((value) => value !== ""))];
}

/**
 * Why a made exercise cannot be saved, in words for the person filling it in;
 * empty when it can.
 */
export function customExerciseProblems(form: CustomExerciseForm): string[] {
  const problems: string[] = [];
  if (form.name.trim() === "") {
    problems.push("Give the exercise a name.");
  }
  if (!Number.isInteger(form.defaultSetCount) || form.defaultSetCount < 1 || form.defaultSetCount > MAX_DEFAULT_SET_COUNT) {
    problems.push(`Sets must be a whole number from 1 to ${MAX_DEFAULT_SET_COUNT}.`);
  }
  if (form.loadFraction != null && !(form.loadFraction > 0 && form.loadFraction <= 1)) {
    problems.push("Body weight moved must be more than 0% and at most 100%.");
  }
  if (!MOVEMENT_PATTERN_IDS.includes(form.movementPattern)) {
    problems.push("Pick one of the movement types.");
  }
  if (!CUSTOM_EXERCISE_KINDS.some((kind) => kind.id === form.kind)) {
    problems.push("Pick what is counted in each set.");
  }
  return problems;
}

/**
 * Why a finished exercise a client sends cannot be kept, whoever made it: the
 * same rules the form holds a person to, for what arrives over the wire.
 */
export function customExerciseItemProblems(item: ExerciseCatalogItem): string[] {
  const problems: string[] = [];
  if (item.name.trim() === "") {
    problems.push("Give the exercise a name.");
  }
  if (item.metrics.length === 0) {
    problems.push("An exercise counts something in each set.");
  }
  if (item.setTypes.length === 0) {
    problems.push("An exercise allows at least one kind of set.");
  }
  if (!Number.isInteger(item.defaultSetCount) || item.defaultSetCount < 1 || item.defaultSetCount > MAX_DEFAULT_SET_COUNT) {
    problems.push(`Sets must be a whole number from 1 to ${MAX_DEFAULT_SET_COUNT}.`);
  }
  return problems;
}

/**
 * The exercise a form makes, for saving: the same shape as every exercise in
 * the shared catalogue, marked as the person's own. Throws if the form does
 * not hold together; check it with {@link customExerciseProblems} first.
 */
export function customExerciseFromForm(input: {
  id: string;
  form: CustomExerciseForm;
  /** Where its photo is served from, when it has one; kept as it is on an edit. */
  imageUrl?: string;
  forkedFrom?: ExerciseCatalogItem["forkedFrom"];
  /** When it is saved (epoch ms). */
  updatedAt?: number;
}): ExerciseCatalogItem {
  const { form } = input;
  const kind = CUSTOM_EXERCISE_KINDS.find((candidate) => candidate.id === form.kind) ?? CUSTOM_EXERCISE_KINDS[0]!;
  const description = form.description.trim();
  const aliases = cleaned(form.aliases);
  return exerciseCatalogItemSchema.parse({
    id: input.id,
    name: form.name.trim(),
    ...(aliases.length > 0 ? { aliases } : {}),
    muscles: allocationOfWeights(form.muscles),
    ...(form.loadFraction != null ? { loadFraction: form.loadFraction } : {}),
    categories: cleaned(form.categories),
    equipment: cleaned(form.equipment),
    movementPattern: form.movementPattern,
    metrics: kind.metrics.map((metric) => ({ ...metric })),
    setTypes: customExerciseSetTypes(form.unilateral),
    defaultSetCount: form.defaultSetCount,
    defaultValues: { ...kind.defaultValues },
    ...(description === "" ? {} : { description }),
    ...(input.imageUrl != null ? { imageUrl: input.imageUrl } : {}),
    ...(input.forkedFrom != null ? { forkedFrom: input.forkedFrom } : {}),
    custom: true,
    ...(input.updatedAt != null ? { updatedAt: input.updatedAt } : {}),
  });
}
