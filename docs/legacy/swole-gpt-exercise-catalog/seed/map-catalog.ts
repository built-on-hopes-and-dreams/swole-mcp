import {
  BODYWEIGHT_REPS,
  CARDIO_METRICS,
  HOLD_METRICS,
  PLANK_METRICS,
  STANDARD_SET_TYPES,
  TREADMILL_METRICS,
  UNILATERAL_SET_TYPES,
  WEIGHT_REPS,
  exerciseCatalogItemSchema,
  loadFractionAssignment,
  movementPatternSchema,
  type ExerciseCatalogItem,
  type MetricDef,
  type MuscleShare,
  type MuscleShareSlug,
  type SetValues,
} from "@swole-gpt/domain";
import { z } from "zod";
import movementPatternsSource from "./catalog/movement-patterns.json" with { type: "json" };
import { FREE_EXERCISE_DB_IMAGE_BASE } from "./catalog/pin";

/**
 * Movement pattern per catalogue id, labelled by scripts/movement-tags.
 * Every mapped exercise must have one.
 */
const MOVEMENT_PATTERNS = z
  .record(z.string(), movementPatternSchema)
  .parse(movementPatternsSource);

/**
 * Upstream: yuhonas/free-exercise-db. Muscle names are the schema enum;
 * unknown values throw so a dataset bump cannot silently drop or invent data.
 */
export const SOURCE_MUSCLES = [
  "abdominals",
  "abductors",
  "adductors",
  "biceps",
  "calves",
  "chest",
  "forearms",
  "glutes",
  "hamstrings",
  "lats",
  "lower back",
  "middle back",
  "neck",
  "quadriceps",
  "shoulders",
  "traps",
  "triceps",
] as const;
export type SourceMuscle = (typeof SOURCE_MUSCLES)[number];

const sourceMuscleSchema = z.enum(SOURCE_MUSCLES);

export const SOURCE_EQUIPMENT = [
  "medicine ball",
  "dumbbell",
  "body only",
  "bands",
  "kettlebells",
  "foam roll",
  "cable",
  "machine",
  "barbell",
  "exercise ball",
  "e-z curl bar",
  "other",
] as const;
export type SourceEquipment = (typeof SOURCE_EQUIPMENT)[number];

const sourceEquipmentSchema = z.enum(SOURCE_EQUIPMENT);

export const SOURCE_CATEGORIES = [
  "powerlifting",
  "strength",
  "stretching",
  "cardio",
  "olympic weightlifting",
  "strongman",
  "plyometrics",
] as const;

export const freeExerciseSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  force: z.enum(["static", "pull", "push"]).nullable(),
  level: z.enum(["beginner", "intermediate", "expert"]),
  mechanic: z.enum(["isolation", "compound"]).nullable(),
  equipment: sourceEquipmentSchema.nullable(),
  primaryMuscles: z.array(sourceMuscleSchema).min(1),
  secondaryMuscles: z.array(sourceMuscleSchema),
  instructions: z.array(z.string()),
  category: z.enum(SOURCE_CATEGORIES),
  images: z.array(z.string()),
});
export type FreeExercise = z.infer<typeof freeExerciseSchema>;

/** Neck is not on the body map; primary-neck rows are dropped, not remapped. */
export const SOURCE_MUSCLE_TO_SLUG: Record<
  SourceMuscle,
  MuscleShareSlug | null
> = {
  abdominals: "abs",
  abductors: "abductors",
  adductors: "adductors",
  biceps: "biceps",
  calves: "calves",
  chest: "chest",
  forearms: "forearm",
  glutes: "gluteal",
  hamstrings: "hamstring",
  lats: "upper-back",
  "lower back": "lower-back",
  "middle back": "upper-back",
  neck: null,
  quadriceps: "quadriceps",
  shoulders: "deltoids",
  traps: "trapezius",
  triceps: "triceps",
};

export const SOURCE_EQUIPMENT_TO_SLUG: Record<SourceEquipment, string> = {
  "medicine ball": "medicine-ball",
  dumbbell: "dumbbell",
  "body only": "bodyweight",
  bands: "bands",
  kettlebells: "kettlebell",
  "foam roll": "foam-roller",
  cable: "cable",
  machine: "machine",
  barbell: "barbell",
  "exercise ball": "exercise-ball",
  "e-z curl bar": "ez-bar",
  other: "other",
};

export const SOURCE_CATEGORY_TO_SLUG: Record<
  (typeof SOURCE_CATEGORIES)[number],
  string
> = {
  powerlifting: "powerlifting",
  strength: "strength",
  stretching: "stretching",
  cardio: "cardio",
  "olympic weightlifting": "olympic",
  strongman: "strongman",
  plyometrics: "plyometrics",
};

/**
 * Keep the original 12 catalogue ids so logged workouts keep their
 * catalogExerciseId. Source id → existing id.
 */
export const LEGACY_CATALOG_IDS: Readonly<Record<string, string>> = {
  "Barbell_Bench_Press_-_Medium_Grip": "cat-bench",
  Incline_Dumbbell_Press: "cat-incline-db",
  Weighted_Pull_Ups: "cat-pullups",
  "Wide-Grip_Lat_Pulldown": "cat-lat-pulldown",
  Barbell_Squat: "cat-squat",
  Romanian_Deadlift: "cat-rdl",
  Plank: "cat-plank",
  Walking_Treadmill: "cat-treadmill",
  Pushups: "cat-pushups",
  Standing_Military_Press: "cat-ohp",
  Dumbbell_Bicep_Curl: "cat-curl",
  Leg_Press: "cat-leg-press",
};

/**
 * Source ids whose kebab form collides with a reserved legacy id that
 * belongs to a different row. Missing entries throw in catalogIdFor.
 */
export const CATALOG_ID_OVERRIDES: Readonly<Record<string, string>> = {
  Pullups: "cat-pullups-bodyweight",
};

export const LEGACY_ALIASES: Readonly<Record<string, readonly string[]>> = {
  "cat-bench": ["bench", "bb bench", "barbell bench press"],
  "cat-incline-db": ["incline press", "db incline"],
  "cat-pullups": ["pull ups", "pullups", "weighted pull ups"],
  "cat-lat-pulldown": ["pulldown", "lat pulldown"],
  "cat-squat": ["squat", "bb squat", "back squat"],
  "cat-rdl": ["rdl", "romanian dl"],
  "cat-butterfly": ["seated chest fly", "pec deck", "machine fly"],
  "cat-plank": ["plank", "weighted plank"],
  "cat-treadmill": ["treadmill", "incline walk"],
  "cat-pushups": ["pushups", "push ups"],
  "cat-ohp": ["ohp", "military press", "overhead press"],
  "cat-curl": ["curl", "db curl"],
  "cat-leg-press": ["leg press"],
};

/** Every cardio source id must appear here; missing keys throw. */
export const CARDIO_EQUIPMENT: Readonly<Record<string, string>> = {
  Bicycling: "bike",
  Bicycling_Stationary: "bike",
  Elliptical_Trainer: "elliptical",
  Jogging_Treadmill: "treadmill",
  Prowler_Sprint: "sled",
  Recumbent_Bike: "bike",
  Rope_Jumping: "jump-rope",
  Rowing_Stationary: "rower",
  Running_Treadmill: "treadmill",
  Skating: "other",
  Stairmaster: "stair-climber",
  Step_Mill: "stair-climber",
  Trail_Running_Walking: "bodyweight",
  Walking_Treadmill: "treadmill",
};

export const TREADMILL_DEFAULTS: Readonly<Record<string, SetValues>> = {
  Walking_Treadmill: { duration: 600, distance: 1200, incline: 8 },
  Jogging_Treadmill: { duration: 1200, distance: 3000, incline: 1 },
  Running_Treadmill: { duration: 1200, distance: 4000, incline: 1 },
};

const PRIMARY_WEIGHT = 3;
const SECONDARY_WEIGHT = 1;
const SHARE_DECIMALS = 4;

const LOWER_BODY_SLUGS = new Set<MuscleShareSlug>([
  "quadriceps",
  "hamstring",
  "gluteal",
  "adductors",
  "abductors",
  "calves",
]);

const UNILATERAL_NAME =
  /\b(one[-\s]?arm|one[-\s]?leg|single[-\s]?arm|single[-\s]?leg|alternat(?:e|ing)|split squat|bulgarian|lunge|pistol|unilateral)\b/i;


export function catalogIdFor(sourceId: string): string {
  const legacy = LEGACY_CATALOG_IDS[sourceId];
  if (legacy != null) {
    return legacy;
  }
  const override = CATALOG_ID_OVERRIDES[sourceId];
  if (override != null) {
    return override;
  }
  const kebab = sourceId
    .replace(/_/g, "-")
    .replace(/[^\w-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
  const id = `cat-${kebab}`;
  const reserved = new Set(Object.values(LEGACY_CATALOG_IDS));
  if (reserved.has(id)) {
    throw new Error(
      `${sourceId} kebab-collides with reserved id ${id}; add CATALOG_ID_OVERRIDES`,
    );
  }
  return id;
}

export function muscleSharesOf(source: FreeExercise): MuscleShare[] | null {
  const hasMappedPrimary = source.primaryMuscles.some(
    (muscle) => SOURCE_MUSCLE_TO_SLUG[muscle] != null,
  );
  if (!hasMappedPrimary) {
    return null;
  }

  const weights = new Map<MuscleShareSlug, number>();
  const add = (muscle: SourceMuscle, weight: number) => {
    const slug = SOURCE_MUSCLE_TO_SLUG[muscle];
    if (slug == null) {
      return;
    }
    weights.set(slug, (weights.get(slug) ?? 0) + weight);
  };
  for (const muscle of source.primaryMuscles) {
    add(muscle, PRIMARY_WEIGHT);
  }
  for (const muscle of source.secondaryMuscles) {
    add(muscle, SECONDARY_WEIGHT);
  }
  if (weights.size === 0) {
    return null;
  }

  const total = [...weights.values()].reduce((sum, value) => sum + value, 0);
  const scale = 10 ** SHARE_DECIMALS;
  const shares: MuscleShare[] = [...weights.entries()]
    .sort((left, right) => {
      const byShare = right[1] - left[1];
      return byShare !== 0 ? byShare : left[0].localeCompare(right[0]);
    })
    .map(([slug, weight]) => ({
      slug,
      share: Math.round((weight / total) * scale) / scale,
    }));

  const sum = shares.reduce((acc, entry) => acc + entry.share, 0);
  const drift = Math.round((1 - sum) * scale) / scale;
  const first = shares[0];
  if (drift !== 0 && first != null) {
    first.share = Math.round((first.share + drift) * scale) / scale;
  }
  return shares;
}

function equipmentSlugsOf(source: FreeExercise): string[] {
  if (source.category === "cardio") {
    const mapped = CARDIO_EQUIPMENT[source.id];
    if (mapped == null) {
      throw new Error(`cardio ${source.id} has no CARDIO_EQUIPMENT mapping`);
    }
    return [mapped];
  }
  if (source.equipment == null) {
    return ["bodyweight"];
  }
  return [SOURCE_EQUIPMENT_TO_SLUG[source.equipment]];
}

function categoriesOf(source: FreeExercise, equipment: readonly string[]): string[] {
  const categories = [SOURCE_CATEGORY_TO_SLUG[source.category]];
  if (source.mechanic != null) {
    categories.push(source.mechanic);
  }
  if (source.force === "static") {
    categories.push("isometric");
  }
  if (equipment.includes("bodyweight") && source.category === "strength") {
    categories.push("bodyweight");
  }
  return categories;
}

function isUnilateral(source: FreeExercise): boolean {
  return UNILATERAL_NAME.test(source.name) || UNILATERAL_NAME.test(source.id.replace(/_/g, " "));
}

function metricsOf(source: FreeExercise, equipment: readonly string[]): MetricDef[] {
  if (source.category === "cardio") {
    return equipment.includes("treadmill") ? TREADMILL_METRICS : CARDIO_METRICS;
  }
  if (source.category === "stretching") {
    return HOLD_METRICS;
  }
  if (source.force === "static") {
    return PLANK_METRICS;
  }
  if (equipment.includes("bodyweight")) {
    return BODYWEIGHT_REPS;
  }
  return WEIGHT_REPS;
}

/**
 * Cited loadFraction from the domain family table. Seed only calls this.
 */
export function loadFractionOf(
  source: FreeExercise,
  metrics: readonly MetricDef[],
): number | undefined {
  return loadFractionAssignment({ name: source.name, metrics })?.fraction;
}

function metricsEqual(left: readonly MetricDef[], right: readonly MetricDef[]): boolean {
  return (
    left.length === right.length &&
    left.every((metric, index) => metric.key === right[index].key && metric.kind === right[index].kind)
  );
}

function defaultWeightKg(
  equipment: string,
  primary: MuscleShareSlug | undefined,
  isolation: boolean,
): number {
  const lower = primary != null && LOWER_BODY_SLUGS.has(primary);
  switch (equipment) {
    case "barbell":
      return isolation ? 25 : lower ? 80 : 50;
    case "dumbbell":
      return isolation ? 12 : lower ? 20 : 16;
    case "cable":
      return isolation ? 20 : 30;
    case "machine":
      return isolation ? 30 : lower ? 120 : 50;
    case "kettlebell":
      return 16;
    case "ez-bar":
      return 20;
    case "bands":
      return 15;
    case "medicine-ball":
      return 6;
    case "other":
      return 10;
    default:
      return isolation ? 15 : 25;
  }
}

function defaultValuesOf(
  source: FreeExercise,
  metrics: readonly MetricDef[],
  equipment: readonly string[],
  muscles: readonly MuscleShare[],
): SetValues | undefined {
  if (metricsEqual(metrics, TREADMILL_METRICS)) {
    const defaults = TREADMILL_DEFAULTS[source.id];
    if (defaults == null) {
      throw new Error(`treadmill ${source.id} has no TREADMILL_DEFAULTS`);
    }
    return { ...defaults };
  }
  if (metricsEqual(metrics, CARDIO_METRICS)) {
    return { duration: 600, distance: 1000 };
  }
  if (metricsEqual(metrics, HOLD_METRICS)) {
    return { duration: 30 };
  }
  if (metricsEqual(metrics, PLANK_METRICS)) {
    return { duration: 45 };
  }
  if (metricsEqual(metrics, BODYWEIGHT_REPS)) {
    return { reps: 10 };
  }
  if (metricsEqual(metrics, WEIGHT_REPS)) {
    const isolation = source.mechanic === "isolation";
    return {
      weight: defaultWeightKg(equipment[0] ?? "other", muscles[0]?.slug, isolation),
      reps: isolation ? 12 : 8,
    };
  }
  return undefined;
}

function descriptionOf(source: FreeExercise): string | undefined {
  const text = source.instructions
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join(" ");
  if (text.length === 0) {
    return undefined;
  }
  if (text.length <= 420) {
    return text;
  }
  const slice = text.slice(0, 420);
  const sentence = slice.lastIndexOf(". ");
  return (sentence >= 80 ? slice.slice(0, sentence + 1) : slice).trim();
}

function aliasesOf(source: FreeExercise, id: string): string[] | undefined {
  const aliases = new Set<string>(LEGACY_ALIASES[id] ?? []);
  const spaced = source.id.replace(/_/g, " ").replace(/-/g, " ").toLowerCase();
  if (spaced !== source.name.toLowerCase()) {
    aliases.add(spaced);
  }
  if (aliases.size === 0) {
    return undefined;
  }
  return [...aliases];
}

function imageUrlOf(source: FreeExercise): string | undefined {
  const path = source.images[0];
  if (path == null || path.length === 0) {
    return undefined;
  }
  return `${FREE_EXERCISE_DB_IMAGE_BASE}/${path}`;
}

export function mapFreeExercise(raw: unknown): ExerciseCatalogItem | null {
  return mapParsedExercise(freeExerciseSchema.parse(raw));
}

function mapParsedExercise(source: FreeExercise): ExerciseCatalogItem | null {
  const muscles = muscleSharesOf(source);
  if (muscles == null) {
    return null;
  }
  const equipment = equipmentSlugsOf(source);
  const metrics = metricsOf(source, equipment);
  const id = catalogIdFor(source.id);
  const loadFraction = loadFractionOf(source, metrics);
  const movementPattern = MOVEMENT_PATTERNS[id];
  if (movementPattern == null) {
    throw new Error(
      `${id} has no movement pattern; label it with scripts/movement-tags`,
    );
  }
  const item: ExerciseCatalogItem = {
    id,
    name: source.name,
    muscles,
    categories: categoriesOf(source, equipment),
    equipment,
    movementPattern,
    metrics,
    setTypes: isUnilateral(source) ? [...UNILATERAL_SET_TYPES] : [...STANDARD_SET_TYPES],
    defaultSetCount: source.category === "cardio" ? 1 : 3,
  };
  const aliases = aliasesOf(source, id);
  if (aliases != null) {
    item.aliases = aliases;
  }
  if (loadFraction != null) {
    item.loadFraction = loadFraction;
  }
  const defaultValues = defaultValuesOf(source, metrics, equipment, muscles);
  if (defaultValues != null) {
    item.defaultValues = defaultValues;
  }
  const description = descriptionOf(source);
  if (description != null) {
    item.description = description;
  }
  const imageUrl = imageUrlOf(source);
  if (imageUrl != null) {
    item.imageUrl = imageUrl;
  }
  return exerciseCatalogItemSchema.parse(item);
}

export function mapCatalog(raw: unknown): ExerciseCatalogItem[] {
  if (!Array.isArray(raw)) {
    throw new Error("free-exercise-db snapshot must be an array");
  }
  const sources = raw.map((row) => freeExerciseSchema.parse(row));
  const cardioIds = new Set(
    sources.filter((row) => row.category === "cardio").map((row) => row.id),
  );
  for (const id of cardioIds) {
    if (CARDIO_EQUIPMENT[id] == null) {
      throw new Error(`cardio ${id} has no CARDIO_EQUIPMENT mapping`);
    }
  }
  for (const id of Object.keys(CARDIO_EQUIPMENT)) {
    if (!cardioIds.has(id)) {
      throw new Error(`CARDIO_EQUIPMENT extra id ${id} is not in the snapshot`);
    }
  }

  const items: ExerciseCatalogItem[] = [];
  const seen = new Set<string>();
  for (const source of sources) {
    const item = mapParsedExercise(source);
    if (item == null) {
      continue;
    }
    if (seen.has(item.id)) {
      throw new Error(`duplicate catalogue id ${item.id}`);
    }
    seen.add(item.id);
    items.push(item);
  }
  if (items.length === 0) {
    throw new Error("mapped catalogue is empty");
  }
  return items;
}
