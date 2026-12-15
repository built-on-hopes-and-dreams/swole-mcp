/**
 * Exercises (ADR 0021): one document shape for the shared catalogue and for a user's own
 * exercises. The catalogue's ids are stable slugs (`cat-…`); a user's own are UUIDs made on the
 * device. Workouts reference an exercise by id and snapshot its name and columns (workout.ts);
 * what an exercise *means* (muscles, body fraction) is always read live from here, so a corrected
 * catalogue improves old workouts' heat maps without rewriting them.
 */
import { z } from 'zod';
import { muscleAllocationSchema } from './muscles/types.ts';
import { MUSCLE_TOP_LEVEL_GROUP_IDS, leavesOfShareSlug, topLevelGroupIdOf, type MuscleGroupId } from './muscles/taxonomy.ts';
import { setTypeIdSchema, type SetTypeId } from './set-types.ts';
import { REST_MAX_SEC, metricIdSchema, setValuesSchema } from './workout.ts';
import { metric, type MetricId } from './metrics.ts';
import { QUANTITIES } from './units.ts';

// ── vocabularies ──────────────────────────────────────────────────────────────

export const EQUIPMENT = [
  { id: 'barbell', label: 'Barbell' },
  { id: 'dumbbell', label: 'Dumbbell' },
  { id: 'kettlebell', label: 'Kettlebell' },
  { id: 'cable', label: 'Cable' },
  { id: 'machine', label: 'Machine' },
  { id: 'bodyweight', label: 'Bodyweight' },
  { id: 'bands', label: 'Bands' },
  { id: 'ez-bar', label: 'EZ bar' },
  { id: 'medicine-ball', label: 'Medicine ball' },
  { id: 'exercise-ball', label: 'Exercise ball' },
  { id: 'foam-roller', label: 'Foam roller' },
  { id: 'treadmill', label: 'Treadmill' },
  { id: 'bike', label: 'Bike' },
  { id: 'rower', label: 'Rower' },
  { id: 'elliptical', label: 'Elliptical' },
  { id: 'stair-climber', label: 'Stair climber' },
  { id: 'sled', label: 'Sled' },
  { id: 'jump-rope', label: 'Jump rope' },
  { id: 'pull-up-bar', label: 'Pull-up bar' },
  { id: 'dip-bars', label: 'Dip bars' },
  { id: 'bench', label: 'Bench' },
  { id: 'box', label: 'Box' },
  { id: 'plate', label: 'Weight plate' },
  { id: 'suspension', label: 'Rings or straps' },
  { id: 'trap-bar', label: 'Trap bar' },
  { id: 'chains', label: 'Chains' },
  { id: 'rope', label: 'Rope' },
  { id: 'ab-wheel', label: 'Ab wheel' },
  { id: 'belt', label: 'Dip belt' },
  { id: 'strongman', label: 'Strongman gear' },
  { id: 'other', label: 'Other' },
] as const;
export type EquipmentId = (typeof EQUIPMENT)[number]['id'];
export const equipmentIdSchema = z.enum(EQUIPMENT.map((e) => e.id) as [EquipmentId, ...EquipmentId[]]);

export const CATEGORIES = [
  { id: 'strength', label: 'Strength' },
  { id: 'compound', label: 'Compound' },
  { id: 'isolation', label: 'Isolation' },
  { id: 'bodyweight', label: 'Bodyweight' },
  { id: 'isometric', label: 'Isometric' },
  { id: 'stretching', label: 'Stretching' },
  { id: 'plyometrics', label: 'Plyometrics' },
  { id: 'cardio', label: 'Cardio' },
  { id: 'powerlifting', label: 'Powerlifting' },
  { id: 'olympic', label: 'Olympic' },
  { id: 'strongman', label: 'Strongman' },
] as const;
export type CategoryId = (typeof CATEGORIES)[number]['id'];
export const categoryIdSchema = z.enum(CATEGORIES.map((c) => c.id) as [CategoryId, ...CategoryId[]]);

/** Which joint moves and how. `phrases` are what people type for it (lowercase, singular). */
export const MOVEMENT_PATTERNS = [
  { id: 'horizontal-press', label: 'Horizontal press', phrases: ['bench press', 'chest press', 'floor press', 'push up', 'pushup'] },
  { id: 'incline-press', label: 'Incline press', phrases: ['incline press', 'incline bench'] },
  { id: 'vertical-press', label: 'Overhead press', phrases: ['overhead press', 'shoulder press', 'military press', 'ohp', 'arnold press', 'push press'] },
  { id: 'chest-fly', label: 'Chest fly', phrases: ['chest fly', 'pec fly', 'pec deck', 'cable fly', 'cable crossover', 'crossover', 'butterfly'] },
  { id: 'rear-delt-fly', label: 'Rear delt fly', phrases: ['reverse fly', 'rear delt fly', 'rear fly', 'rear delt raise', 'reverse pec deck', 'pull apart', 'face pull'] },
  { id: 'lateral-raise', label: 'Lateral raise', phrases: ['lateral raise', 'side raise', 'lat raise'] },
  { id: 'front-raise', label: 'Front raise', phrases: ['front raise'] },
  { id: 'horizontal-row', label: 'Row', phrases: ['row', 'seated row', 'cable row', 'bent over row'] },
  { id: 'vertical-pull', label: 'Vertical pull', phrases: ['pull up', 'pullup', 'chin up', 'chinup', 'pulldown', 'lat pulldown'] },
  { id: 'straight-arm-pull', label: 'Straight-arm pull', phrases: ['straight arm pulldown', 'pullover'] },
  { id: 'upright-row', label: 'Upright row', phrases: ['upright row'] },
  { id: 'shrug', label: 'Shrug', phrases: ['shrug'] },
  { id: 'elbow-flexion', label: 'Curl', phrases: ['curl', 'bicep curl', 'hammer curl', 'preacher curl'] },
  { id: 'elbow-extension', label: 'Triceps extension', phrases: ['tricep extension', 'skull crusher', 'skullcrusher', 'pushdown', 'kickback', 'french press'] },
  { id: 'wrist', label: 'Wrist', phrases: ['wrist curl', 'wrist roller', 'grip'] },
  { id: 'squat', label: 'Squat', phrases: ['squat', 'leg press', 'hack squat'] },
  { id: 'lunge', label: 'Lunge', phrases: ['lunge', 'split squat', 'step up'] },
  { id: 'hip-hinge', label: 'Hip hinge', phrases: ['deadlift', 'rdl', 'romanian deadlift', 'good morning', 'back extension', 'hyperextension'] },
  { id: 'hip-thrust', label: 'Hip thrust', phrases: ['hip thrust', 'glute bridge'] },
  { id: 'knee-extension', label: 'Leg extension', phrases: ['leg extension'] },
  { id: 'knee-flexion', label: 'Leg curl', phrases: ['leg curl', 'hamstring curl', 'nordic curl'] },
  { id: 'hip-abduction', label: 'Hip abduction', phrases: ['abduction', 'hip abduction'] },
  { id: 'hip-adduction', label: 'Hip adduction', phrases: ['adduction', 'hip adduction'] },
  { id: 'calf-raise', label: 'Calf raise', phrases: ['calf raise', 'calf press'] },
  { id: 'core-flexion', label: 'Crunch', phrases: ['crunch', 'sit up', 'situp', 'leg raise', 'knee raise'] },
  { id: 'core-rotation', label: 'Rotation', phrases: ['russian twist', 'woodchop', 'wood chop', 'twist'] },
  { id: 'core-stability', label: 'Core stability', phrases: ['plank', 'ab rollout', 'ab wheel', 'pallof press'] },
  { id: 'carry', label: 'Carry', phrases: ['carry', 'farmer walk'] },
  { id: 'olympic-lift', label: 'Olympic lift', phrases: ['clean', 'snatch', 'jerk', 'power clean', 'clean and jerk'] },
  { id: 'plyometric', label: 'Jump', phrases: ['jump', 'box jump', 'plyo', 'plyometric'] },
  { id: 'cardio', label: 'Cardio', phrases: ['cardio', 'running', 'run', 'cycling', 'rowing machine'] },
  { id: 'mobility', label: 'Mobility', phrases: ['stretch', 'mobility', 'foam roll'] },
  { id: 'other', label: 'Other', phrases: [] },
] as const satisfies readonly { id: string; label: string; phrases: readonly string[] }[];
export type MovementPatternId = (typeof MOVEMENT_PATTERNS)[number]['id'];
export const movementPatternSchema = z.enum(MOVEMENT_PATTERNS.map((p) => p.id) as [MovementPatternId, ...MovementPatternId[]]);

const labelOf = <T extends { id: string; label: string }>(list: readonly T[]) => {
  const m = new Map(list.map((x) => [x.id, x.label]));
  return (id: string) => m.get(id) ?? id;
};
export const equipmentLabel = labelOf(EQUIPMENT);
export const categoryLabel = labelOf(CATEGORIES);
export const movementPatternLabel = labelOf(MOVEMENT_PATTERNS);

// ── ids ───────────────────────────────────────────────────────────────────────

/** Catalogue ids are stable slugs; the database enforces the same rule (owner null ⇔ `cat-`). */
export const CATALOG_ID_PATTERN = /^cat-[a-z0-9-]+$/;
export const isCatalogId = (id: string) => CATALOG_ID_PATTERN.test(id);

// ── documents ─────────────────────────────────────────────────────────────────

/** Storage bucket the catalogue photos are mirrored into (scripts/catalog/images.ts). Public read. */
export const EXERCISE_IMAGE_BUCKET = 'exercise-images';
const EXERCISE_IMAGE_PATH = /^cat-[a-z0-9-]+\.(jpg|jpeg|png|webp)$/;

/** A catalogue photo's name in the bucket: the exercise id and the source file's type ("cat-bench-press.jpg"). */
export function exerciseImagePath(id: string, sourceUrl: string): string {
  // The path's last part, without a query or fragment (the shared lib has no URL class).
  const file = sourceUrl.split(/[?#]/)[0]!;
  const ext = /\.(jpe?g|png|webp)$/i.exec(file)?.[1]?.toLowerCase();
  if (!ext) throw new Error(`${id}: photo ${sourceUrl} is not a jpg, png or webp`);
  return `${id}.${ext}`;
}

export const MAX_DEFAULT_SET_COUNT = 20;

/** An exercise as every screen and stat reads it. All values SI. */
export const exerciseSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().trim().min(1).max(80),
  aliases: z.array(z.string().max(80)).max(20).default([]),
  /** Shares of the work per muscle (taxonomy slugs), summing to 1. Empty = not known. */
  muscles: muscleAllocationSchema.default([]),
  /** Share of body mass lifted per rep (pull-up ≈ 1, push-up ≈ 0.65); 0 for external loads. */
  bodyFraction: z.number().min(0).max(1).default(0),
  categories: z.array(categoryIdSchema).max(CATEGORIES.length).default([]),
  equipment: z.array(equipmentIdSchema).max(EQUIPMENT.length).default([]),
  movementPattern: movementPatternSchema.default('other'),
  /** Set columns in display order. */
  metrics: z.array(metricIdSchema).min(1).max(6),
  /** Structural set types (techniques are added from metrics: `setTypesFor`). */
  setTypes: z.array(setTypeIdSchema).min(1).default(['warmup', 'main', 'cooldown']),
  defaultSetCount: z.number().int().min(1).max(MAX_DEFAULT_SET_COUNT).default(3),
  /** Values a new set starts with. */
  defaults: setValuesSchema.default({}),
  description: z.string().max(4000).default(''),
  /** The photo's name in the public `exercise-images` storage bucket (`exerciseImagePath`); null = none. */
  imagePath: z.string().regex(EXERCISE_IMAGE_PATH).nullable().default(null),
  /** The exercise this one was copied from (a friend's, when forking a template). */
  forkedFromId: z.string().nullable().default(null),
  /**
   * Only on a catalogue exercise that left the catalogue: the one that took its place (design doc:
   * slugs are never renamed, a retired one gets replaced_by). Set from data/exercises/replacements.json.
   */
  replacedBy: z.string().regex(CATALOG_ID_PATTERN).optional(),
});
export type Exercise = z.infer<typeof exerciseSchema>;

/** A user's own exercise: device-made UUID and a last-write-wins stamp (ADR 0008). */
/** Your own exercise: never a catalogue photo or a catalogue replacement link. */
export const customExerciseSchema = exerciseSchema.omit({ replacedBy: true }).extend({
  id: z.uuid(),
  imagePath: z.null().default(null),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type CustomExercise = z.infer<typeof customExerciseSchema>;

/** Units a metric's column can show in (empty for counts and one-unit quantities like time). */
export function unitChoicesFor(m: MetricId): readonly string[] {
  const q = metric(m).quantity;
  if (q === 'count') return [];
  const units: readonly string[] = QUANTITIES.find((x) => x.id === q)?.units ?? [];
  return units.length > 1 ? units : [];
}

/**
 * "My settings for this exercise": works for catalogue and own exercises alike. Synced per (user,
 * exercise); the whole row is the unit of last-write-wins (design doc, exercise_prefs).
 * `units` and `restSec` are what the exercise starts with when it is added to a workout or a
 * template: the plan copies them, so changing them later never changes a logged workout.
 */
export const exercisePrefSchema = z.object({
  exerciseId: z.string().min(1).max(80),
  favorite: z.boolean().default(false),
  /** Pinned note: shown on the exercise in every workout. */
  note: z.string().max(2000).default(''),
  /**
   * Unit per column, e.g. {"load":"lb"}: display only, values stay SI. A column left out shows the
   * profile's unit. Stored as written: a unit or column a later version no longer offers stays in
   * the row, so the row (favourite, note, rest) still loads, and is skipped where units are used
   * (`usableUnits`). New choices are checked where they are made.
   */
  units: z.record(z.string().max(40), z.string().max(40)).default({}),
  /** Rest after each set when the exercise is added; null = none set (sets start with no rest). */
  restSec: z.number().int().min(0).max(REST_MAX_SEC).nullable().default(null),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type ExercisePref = z.infer<typeof exercisePrefSchema>;

/**
 * The first unit in `next` that is a new choice (not already saved in `before`) and not a unit its
 * column offers, or null. A unit saved earlier stays allowed, so an old setting never blocks
 * saving the rest of the row.
 */
export function newUnitProblem(next: Readonly<Record<string, string>>, before: Readonly<Record<string, string>> = {}): { metric: string; unit: string } | null {
  for (const [m, u] of Object.entries(next)) {
    if (before[m] === u) continue;
    const ok = metricIdSchema.safeParse(m).success && unitChoicesFor(m as MetricId).includes(u);
    if (!ok) return { metric: m, unit: u };
  }
  return null;
}

/** The saved units that still apply to these columns: a unit no longer offered, or for a column the exercise doesn't have, is skipped. */
export function usableUnits(units: Readonly<Record<string, string>>, metrics: readonly MetricId[]): Partial<Record<MetricId, string>> {
  const out: Partial<Record<MetricId, string>> = {};
  for (const m of metrics) {
    const u = units[m];
    if (u && unitChoicesFor(m).includes(u)) out[m] = u;
  }
  return out;
}

/**
 * GET /exercises?since=<version>. Each `doc` is checked on the phone one by one with
 * exerciseSchema: a row an older app can't read yet is skipped, never the whole update.
 */
export const catalogPullResponseSchema = z.object({
  version: z.number().int().min(0),
  exercises: z.array(
    z.object({
      doc: z.unknown(),
      deleted: z.boolean(),
      /** The server's meaning-search vector for this row (catalogVectorSchema), checked on the phone; null when none was made. */
      vector: z.unknown().optional(),
    }),
  ),
});
export type CatalogPullResponse = z.infer<typeof catalogPullResponseSchema>;

// ── columns of an exercise a user makes ───────────────────────────────────────

/**
 * What a user may log on an exercise they make: any mix of these, shown on a set in this order.
 * `load` is "Weight"; on a move that lifts the body it is stored as `added_load` (ADR 0022).
 * Rest and body weight are not columns: rest is on every set, body weight comes from the profile.
 */
export const CUSTOM_METRICS = ['load', 'assistance', 'reps', 'level', 'distance', 'height', 'duration', 'speed', 'pace', 'calories'] as const satisfies readonly MetricId[];
export type CustomMetricId = (typeof CUSTOM_METRICS)[number];

/** How much of the lifter's body a move lifts. `fraction` is the exercise's `bodyFraction`. */
export const BODY_SHARES = [
  { id: 'none', label: 'No', detail: 'Barbell, machine, cardio', fraction: 0 },
  { id: 'part', label: 'Part of it', detail: 'Push-up, inverted row', fraction: 0.65 },
  { id: 'full', label: 'All of it', detail: 'Pull-up, dip', fraction: 1 },
] as const;
export type BodyShareId = (typeof BODY_SHARES)[number]['id'];

export const bodyShareOf = (bodyFraction: number): BodyShareId => (bodyFraction <= 0 ? 'none' : bodyFraction >= 0.9 ? 'full' : 'part');

export interface CustomColumnsPick {
  metrics: readonly CustomMetricId[];
  body: BodyShareId;
}

/** Values a new set of a fresh exercise starts with. */
const STARTING_VALUES: Partial<Record<MetricId, number>> = { reps: 10, added_load: 0 };

/**
 * The columns, body fraction, starting values and categories that a pick stands for. Assistance
 * only means something on a move that lifts the body, so it is dropped otherwise. `metrics` is
 * empty when nothing was picked; the form asks for at least one.
 */
export function columnsFromPick(pick: CustomColumnsPick): {
  metrics: MetricId[];
  bodyFraction: number;
  defaults: Partial<Record<MetricId, number>>;
  categories: CategoryId[];
} {
  const share = BODY_SHARES.find((b) => b.id === pick.body)!;
  const lifted = share.fraction > 0;
  const picked = CUSTOM_METRICS.filter((m) => pick.metrics.includes(m) && (m !== 'assistance' || lifted));
  const metrics = picked.map((m): MetricId => (m === 'load' && lifted ? 'added_load' : m));
  const defaults: Partial<Record<MetricId, number>> = {};
  for (const m of metrics) if (STARTING_VALUES[m] != null) defaults[m] = STARTING_VALUES[m];
  // A plain hold starts at 30 s; with distance or reps the time is whatever it took.
  if (metrics.length === 1 && metrics[0] === 'duration') defaults.duration = 30;
  const has = (...ms: MetricId[]) => ms.some((m) => metrics.includes(m));
  const categories: CategoryId[] = [];
  if (has('load', 'added_load', 'assistance', 'reps')) categories.push('strength');
  if (lifted) categories.push('bodyweight');
  if (has('distance', 'speed', 'pace', 'calories', 'level')) categories.push('cardio');
  // Time with no reps or cardio column is a hold, weighted or not (plank, wall sit).
  if (has('duration') && !has('reps', 'distance', 'speed', 'pace', 'calories', 'level')) categories.push('isometric');
  return { metrics, bodyFraction: share.fraction, defaults, categories };
}

/**
 * What a pick asks to log that its body choice can't keep: assistance with no body weight lifted.
 * A save must refuse such a pick rather than lose the column (columnsFromPick leaves it out).
 */
export function droppedMetrics(pick: CustomColumnsPick): CustomMetricId[] {
  const kept = new Set<string>(columnsFromPick(pick).metrics);
  return pick.metrics.filter((m) => !kept.has(m) && !(m === 'load' && kept.has('added_load')));
}

/** The pick an exercise's columns stand for: what the edit form opens with. */
export function pickFromColumns(e: Pick<Exercise, 'metrics' | 'bodyFraction'>): CustomColumnsPick {
  const ms = e.metrics.map((m) => (m === 'added_load' ? 'load' : m));
  return { metrics: CUSTOM_METRICS.filter((m) => ms.includes(m)), body: bodyShareOf(e.bodyFraction) };
}

export const structuralSetTypes = (oneSideAtATime: boolean): SetTypeId[] =>
  oneSideAtATime ? ['warmup', 'main', 'left', 'right', 'cooldown'] : ['warmup', 'main', 'cooldown'];

/**
 * Muscle shares from a user's pick: primary muscles take twice the share of secondary ones.
 * Slugs may be groups (Chest) or single muscles; stats split a group over its muscles.
 */
export function sharesFromPick(primary: readonly string[], secondary: readonly string[]): { slug: string; share: number }[] {
  const sec = secondary.filter((s) => !primary.includes(s));
  const total = primary.length * 2 + sec.length;
  if (total === 0) return [];
  const raw = [...primary.map((slug) => ({ slug, w: 2 })), ...sec.map((slug) => ({ slug, w: 1 }))];
  const shares = raw.map(({ slug, w }) => ({ slug, share: Math.round((w / total) * 1000) / 1000 }));
  // Rounding: give the remainder to the first muscle so shares sum to exactly 1.
  const rest = 1 - shares.reduce((s, x) => s + x.share, 0);
  shares[0]!.share = Math.round((shares[0]!.share + rest) * 1000) / 1000;
  return shares;
}

/** Inverse of `sharesFromPick`: the biggest share(s) are primary, the rest secondary. */
export function pickFromShares(muscles: readonly { slug: string; share: number }[]): { primary: string[]; secondary: string[] } {
  if (muscles.length === 0) return { primary: [], secondary: [] };
  const max = Math.max(...muscles.map((m) => m.share));
  return {
    primary: muscles.filter((m) => m.share >= max * 0.75).map((m) => m.slug),
    secondary: muscles.filter((m) => m.share < max * 0.75).map((m) => m.slug),
  };
}

// ── catalogue source → exercise ───────────────────────────────────────────────

/** One row of data/exercises/exercises.json (free-exercise-db + researched muscle shares). */
export interface CatalogSourceRow {
  id: string;
  name: string;
  aliases?: string[];
  muscles: { slug: string; share: number }[];
  loadFraction?: number;
  categories: string[];
  equipment: string[];
  movementPattern: string;
  metrics: { key: string; kind: string; optional?: boolean }[];
  setTypes: string[];
  defaultSetCount: number;
  defaultValues: Record<string, number | null>;
  description?: string;
  /** Where the photo comes from; the catalogue build turns it into `imagePath` and the mirror script copies it. */
  imageUrl?: string;
}

/**
 * The source data speaks in its own metric keys: `weight` becomes `load` for an external load or
 * `added_load` for a bodyweight move (which also gets an added-weight column, starting at 0),
 * an optional weight column is dropped, and `incline` (no metric for it yet) is dropped.
 */
export function exerciseFromCatalogSource(row: CatalogSourceRow): Exercise {
  const bodyFraction = row.loadFraction ?? 0;
  const loadId: MetricId = bodyFraction > 0 ? 'added_load' : 'load';
  const metrics: MetricId[] = [];
  const defaults: Partial<Record<MetricId, number>> = {};
  for (const m of row.metrics) {
    if (m.key === 'incline' || (m.key === 'weight' && m.optional)) continue;
    const id = (m.key === 'weight' ? loadId : m.key) as MetricId;
    metrics.push(id);
    const v = row.defaultValues[m.key];
    if (v != null) defaults[id] = v;
  }
  if (bodyFraction > 0 && !metrics.includes('added_load') && metrics.includes('reps')) {
    metrics.unshift('added_load');
    defaults.added_load = 0;
  }
  return exerciseSchema.parse({
    id: row.id,
    name: row.name,
    aliases: row.aliases ?? [],
    muscles: row.muscles,
    bodyFraction,
    categories: row.categories,
    equipment: row.equipment,
    movementPattern: row.movementPattern,
    metrics,
    setTypes: row.setTypes,
    defaultSetCount: row.defaultSetCount,
    defaults,
    description: row.description ?? '',
    imagePath: row.imageUrl ? exerciseImagePath(row.id, row.imageUrl) : null,
    forkedFromId: null,
  });
}

/**
 * How the work splits over the top-level muscle groups (Chest, Lats, …), for filters and search.
 * A share on a group or a legacy slug is spread evenly over its muscles first.
 */
export function muscleGroupShares(muscles: readonly { slug: string; share: number }[]): Map<MuscleGroupId, number> {
  const out = new Map<MuscleGroupId, number>();
  for (const m of muscles) {
    const leaves = leavesOfShareSlug(m.slug);
    for (const leaf of leaves) {
      const g = topLevelGroupIdOf(leaf);
      out.set(g, (out.get(g) ?? 0) + m.share / leaves.length);
    }
  }
  return out;
}

/**
 * The group an exercise is filed under in a list ("Pullups · Lats"): the group of its single
 * biggest muscle, the same muscle the info drawer lists first. Summing per group would file
 * pull-ups under Biceps, because the arm flexors add up while the back is split into Lats,
 * Upper back and Traps. A whole group (your own exercises) counts as one muscle. A tie goes to
 * the group with the bigger total, then to the first listed.
 */
export function mainMuscleGroup(muscles: readonly { slug: string; share: number }[]): MuscleGroupId | null {
  const totals = muscleGroupShares(muscles);
  let best: { group: MuscleGroupId; share: number } | null = null;
  for (const m of muscles) {
    // A whole top-level group (how your own exercises store muscles) competes as one muscle;
    // splitting it would let a group with few leaves (lats) beat one with many (chest).
    if ((MUSCLE_TOP_LEVEL_GROUP_IDS as readonly string[]).includes(m.slug)) {
      const group = m.slug as MuscleGroupId;
      const better =
        !best || m.share > best.share + 1e-9 || (Math.abs(m.share - best.share) <= 1e-9 && (totals.get(group) ?? 0) > (totals.get(best.group) ?? 0) + 1e-9);
      if (better) best = { group, share: m.share };
      continue;
    }
    const leaves = leavesOfShareSlug(m.slug);
    for (const leaf of leaves) {
      const share = m.share / leaves.length;
      const group = topLevelGroupIdOf(leaf);
      const better =
        !best || share > best.share + 1e-9 || (Math.abs(share - best.share) <= 1e-9 && (totals.get(group) ?? 0) > (totals.get(best.group) ?? 0) + 1e-9);
      if (better) best = { group, share };
    }
  }
  return best?.group ?? null;
}
