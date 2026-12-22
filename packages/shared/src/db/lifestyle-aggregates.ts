/**
 * Diet, body and sleep aggregates (lifestyle 2.4 on the relational schema, ADR 0047): each root and
 * its children read and written as one domain object, so commands, `get_day`, the audit and undo see
 * documents, never rows. Times are ISO with the offset they happened at (2.3); rows store UTC plus
 * whole minutes. Nutrient columns are `NUTRIENT_IDS`, in their keyed units, per the food's basis.
 *
 * Foods are immutable revisions (ADR 0047): a food's domain object carries its current revision, and
 * `toRows` keeps every earlier revision from the stored rows, so a put adds a revision and never
 * deletes one. Entries point at (food, revision), so past logs never move.
 */
import type { AggregateDef, RowSet } from './aggregates.ts';
import { NUTRIENT_IDS, type NutrientId } from '../diet/nutrients.ts';
import type { Nutrients } from '../diet/totals.ts';
import type { DayKind, Phase, PlanTargets } from '../diet/targets.ts';
import { DAY_KINDS } from '../diet/targets.ts';
import type { SleepStage, VitalId } from '../sleep/metrics.ts';
import type { Rec } from './sql.ts';
import { canonicalInstant, isoAtOffset, offsetOf } from './time.ts';
import type { ReferenceSet } from './references.gen.ts';

const num = (v: unknown): number | null => (v == null ? null : Number(v));
const str = (v: unknown): string | null => (v == null ? null : String(v));
const bool = (v: unknown) => v === true || v === 1;
/** `HH:MM` from a stored time (`HH:MM:SS` in Postgres). */
const hhmm = (v: unknown): string | null => (v == null ? null : String(v).slice(0, 5));
/** A `time` column as Postgres stores it (`HH:MM:SS`), so what is written reads back the same. */
export const timeCol = (t: string | null): string | null => (t == null ? null : t.length === 5 ? `${t}:00` : t);

const nutrientCols = (values: Nutrients | null | undefined): Rec => Object.fromEntries(NUTRIENT_IDS.map((id) => [id, values?.[id] ?? null]));
const nutrientsOf = (r: Rec): Nutrients => {
  const out: Nutrients = {};
  for (const id of NUTRIENT_IDS) if (r[id] != null) out[id] = Number(r[id]);
  return out;
};

// ── foods ─────────────────────────────────────────────────────────────────────

export type BasisUnit = 'g' | 'ml' | 'unit';
export type FoodKind = 'food' | 'supplement' | 'recipe';

export interface FoodIngredient {
  foodId: string;
  revision: number;
  /** In the ingredient's basis unit. */
  amount: number;
}

export interface FoodRevision {
  revision: number;
  name: string;
  brand: string | null;
  basisAmount: number;
  basisUnit: BasisUnit;
  yieldG: number | null;
  servings: number | null;
  values: Nutrients;
  ingredients: FoodIngredient[];
  createdAt: string;
  sourceNote: string | null;
}

export interface FoodPortion {
  id: string;
  measureId: string | null;
  label: string;
  /** Basis units per portion. */
  basisAmount: number;
}

export interface Food {
  id: string;
  kind: FoodKind;
  barcode: string | null;
  sourceId: string;
  sourceRef: string | null;
  updatedAt: string | null;
  current: FoodRevision;
  portions: FoodPortion[];
}

const revisionRows = (owner: string, foodId: string, r: FoodRevision, catalogRev: number | null): { food_revisions: Rec[]; recipe_ingredients: Rec[] } => ({
  food_revisions: [
    {
      owner_id: owner,
      food_id: foodId,
      revision: r.revision,
      name: r.name,
      brand: r.brand,
      basis_amount: r.basisAmount,
      basis_unit: r.basisUnit,
      yield_g: r.yieldG,
      servings: r.servings,
      catalog_rev: catalogRev,
      created_at: r.createdAt,
      source_note: r.sourceNote,
      ...nutrientCols(r.values),
    },
  ],
  recipe_ingredients: r.ingredients.map((i, position) => ({ owner_id: owner, food_id: foodId, revision: r.revision, position, ingredient_food_id: i.foodId, ingredient_revision: i.revision, amount: i.amount })),
});

export const revisionOf = (r: Rec, ingredients: readonly Rec[]): FoodRevision => ({
  revision: Number(r.revision),
  name: String(r.name),
  brand: str(r.brand),
  basisAmount: Number(r.basis_amount),
  basisUnit: r.basis_unit as BasisUnit,
  yieldG: num(r.yield_g),
  servings: num(r.servings),
  values: nutrientsOf(r),
  ingredients: ingredients
    .filter((i) => Number(i.revision) === Number(r.revision))
    .sort((a, b) => Number(a.position) - Number(b.position))
    .map((i) => ({ foodId: String(i.ingredient_food_id), revision: Number(i.ingredient_revision), amount: Number(i.amount) })),
  createdAt: String(r.created_at),
  sourceNote: str(r.source_note),
});

export const foodAggregate: AggregateDef<Food> = {
  name: 'food',
  root: 'foods',
  children: ['food_revisions', 'recipe_ingredients', 'food_portions'],
  keep: ['family_id', 'family_main', 'replaced_by_id', 'catalog_rev', 'archived_at'],
  keyOf: (f) => ({ id: f.id }),
  toRows(owner, f, prev) {
    const catalogRev = (prev.foods?.[0]?.catalog_rev as number | null | undefined) ?? null;
    const cur = revisionRows(owner, f.id, f.current, catalogRev);
    const older = (t: 'food_revisions' | 'recipe_ingredients') => (prev[t] ?? []).filter((r) => Number(r.revision) !== f.current.revision);
    return {
      foods: [
        {
          owner_id: owner,
          id: f.id,
          kind: f.kind,
          current_revision: f.current.revision,
          barcode: f.barcode,
          source_id: f.sourceId,
          source_ref: f.sourceRef,
          family_id: null,
          family_main: false,
          replaced_by_id: null,
          catalog_rev: catalogRev,
          archived_at: null,
          updated_at: f.updatedAt,
        },
      ],
      food_revisions: [...older('food_revisions'), ...cur.food_revisions],
      recipe_ingredients: [...older('recipe_ingredients'), ...cur.recipe_ingredients],
      food_portions: f.portions.map((p, position) => ({ owner_id: owner, food_id: f.id, id: p.id, measure_id: p.measureId, label: p.label, basis_amount: p.basisAmount, position })),
    };
  },
  fromRows(rows) {
    const f = rows.foods![0]!;
    const rev = (rows.food_revisions ?? []).find((r) => Number(r.revision) === Number(f.current_revision))!;
    return {
      id: String(f.id),
      kind: f.kind as FoodKind,
      barcode: str(f.barcode),
      sourceId: String(f.source_id),
      sourceRef: str(f.source_ref),
      updatedAt: str(f.updated_at),
      current: revisionOf(rev, rows.recipe_ingredients ?? []),
      portions: [...(rows.food_portions ?? [])]
        .sort((a, b) => Number(a.position) - Number(b.position))
        .map((p) => ({ id: String(p.id), measureId: str(p.measure_id), label: String(p.label), basisAmount: Number(p.basis_amount) })),
    };
  },
};

// ── saved meals and daily stacks ──────────────────────────────────────────────

export interface MealItem {
  foodId: string;
  /** Portions when `portion` is set, else basis units. */
  quantity: number;
  portion: { label: string; basisAmount: number } | null;
}

const itemRows = (owner: string, parentCol: string, parentId: string, items: readonly MealItem[]) =>
  items.map((it, position) => ({
    owner_id: owner,
    [parentCol]: parentId,
    position,
    food_id: it.foodId,
    quantity: it.quantity,
    portion_label: it.portion?.label ?? null,
    portion_basis_amount: it.portion?.basisAmount ?? null,
  }));
const itemsOf = (rows: readonly Rec[] | undefined): MealItem[] =>
  [...(rows ?? [])]
    .sort((a, b) => Number(a.position) - Number(b.position))
    .map((r) => ({ foodId: String(r.food_id), quantity: Number(r.quantity), portion: r.portion_label == null ? null : { label: String(r.portion_label), basisAmount: Number(r.portion_basis_amount) } }));

export interface SavedMeal {
  id: string;
  name: string;
  items: MealItem[];
}

export const savedMealAggregate: AggregateDef<SavedMeal> = {
  name: 'saved_meal',
  root: 'saved_meals',
  children: ['saved_meal_items'],
  keep: ['archived_at'],
  keyOf: (m) => ({ id: m.id }),
  toRows: (owner, m) => ({ saved_meals: [{ owner_id: owner, id: m.id, name: m.name, archived_at: null }], saved_meal_items: itemRows(owner, 'saved_meal_id', m.id, m.items) }),
  fromRows: (rows) => ({ id: String(rows.saved_meals![0]!.id), name: String(rows.saved_meals![0]!.name), items: itemsOf(rows.saved_meal_items) }),
};

export interface DailyStack {
  id: string;
  name: string;
  autoLog: boolean;
  mealSlotId: string;
  /** `HH:MM` local, the time entries are logged at. */
  localTime: string | null;
  items: MealItem[];
}

export const dailyStackAggregate: AggregateDef<DailyStack> = {
  name: 'daily_stack',
  root: 'daily_stacks',
  children: ['daily_stack_items'],
  keep: ['archived_at'],
  keyOf: (s) => ({ id: s.id }),
  toRows: (owner, s) => ({
    daily_stacks: [{ owner_id: owner, id: s.id, name: s.name, auto_log: s.autoLog, meal_slot_id: s.mealSlotId, local_time: timeCol(s.localTime), archived_at: null }],
    daily_stack_items: itemRows(owner, 'stack_id', s.id, s.items),
  }),
  fromRows: (rows) => {
    const s = rows.daily_stacks![0]!;
    return { id: String(s.id), name: String(s.name), autoLog: bool(s.auto_log), mealSlotId: String(s.meal_slot_id), localTime: hhmm(s.local_time), items: itemsOf(rows.daily_stack_items) };
  },
};

// ── food entries ──────────────────────────────────────────────────────────────

export const ENTRY_ORIGIN_IDS = ['search', 'barcode', 'label', 'words', 'recent', 'copy', 'stack', 'saved_meal', 'quick', 'agent'] as const;
export type EntryOriginId = (typeof ENTRY_ORIGIN_IDS)[number];

export interface FoodEntry {
  id: string;
  at: string;
  mealSlotId: string;
  /** null = quick add (values in `quick`). */
  food: { id: string; revision: number } | null;
  quantity: number;
  portion: { label: string; basisAmount: number } | null;
  quickLabel: string | null;
  quick: Nutrients | null;
  origin: EntryOriginId;
  stackId: string | null;
  savedMealId: string | null;
  note: string;
}

export const foodEntryAggregate: AggregateDef<FoodEntry> = {
  name: 'food_entry',
  root: 'food_entries',
  children: ['food_entry_quick_values'],
  keep: [],
  keyOf: (e) => ({ id: e.id }),
  toRows: (owner, e) => ({
    food_entries: [
      {
        owner_id: owner,
        id: e.id,
        at: e.at,
        utc_offset_min: offsetOf(e.at),
        meal_slot_id: e.mealSlotId,
        food_id: e.food?.id ?? null,
        food_revision: e.food?.revision ?? null,
        quantity: e.quantity,
        portion_label: e.portion?.label ?? null,
        portion_basis_amount: e.portion?.basisAmount ?? null,
        quick_label: e.quickLabel,
        origin_id: e.origin,
        stack_id: e.stackId,
        saved_meal_id: e.savedMealId,
        note: e.note,
      },
    ],
    food_entry_quick_values: e.food ? [] : [{ owner_id: owner, entry_id: e.id, ...nutrientCols(e.quick) }],
  }),
  fromRows(rows) {
    const e = rows.food_entries![0]!;
    const q = rows.food_entry_quick_values?.[0];
    return {
      id: String(e.id),
      at: isoAtOffset(String(e.at), Number(e.utc_offset_min)),
      mealSlotId: String(e.meal_slot_id),
      food: e.food_id == null ? null : { id: String(e.food_id), revision: Number(e.food_revision) },
      quantity: Number(e.quantity),
      portion: e.portion_label == null ? null : { label: String(e.portion_label), basisAmount: Number(e.portion_basis_amount) },
      quickLabel: str(e.quick_label),
      quick: q ? nutrientsOf(q) : null,
      origin: e.origin_id as EntryOriginId,
      stackId: str(e.stack_id),
      savedMealId: str(e.saved_meal_id),
      note: String(e.note ?? ''),
    };
  },
};

// ── nutrition plans, day statuses, water, meal slots ──────────────────────────

export interface NutritionPlan {
  id: string;
  effectiveFrom: string;
  phase: Phase;
  rateKgPerWeek: number;
  status: 'active' | 'proposed';
  energyFloorJ: number;
  lossLineKgPerWeek: number;
  confirmed: { at: string; energyFloorJ: number; lossKgPerWeek: number } | null;
  proposedBy: string | null;
  createdAt: string;
  targets: PlanTargets;
  pinned: NutrientId[];
}

export const nutritionPlanAggregate: AggregateDef<NutritionPlan> = {
  name: 'nutrition_plan',
  root: 'nutrition_plans',
  children: ['nutrition_plan_targets', 'nutrition_plan_pinned_nutrients'],
  keep: [],
  keyOf: (p) => ({ id: p.id }),
  toRows: (owner, p) => ({
    nutrition_plans: [
      {
        owner_id: owner,
        id: p.id,
        effective_from: p.effectiveFrom,
        phase: p.phase,
        rate_kg_per_week: p.rateKgPerWeek,
        status: p.status,
        energy_floor_j: p.energyFloorJ,
        loss_line_kg_per_week: p.lossLineKgPerWeek,
        confirmed_at: p.confirmed?.at ?? null,
        confirmed_energy_floor_j: p.confirmed?.energyFloorJ ?? null,
        confirmed_loss_kg_per_week: p.confirmed?.lossKgPerWeek ?? null,
        proposed_by: p.proposedBy,
        created_at: p.createdAt,
      },
    ],
    nutrition_plan_targets: DAY_KINDS.map((k) => ({
      owner_id: owner,
      plan_id: p.id,
      day_kind: k,
      energy_j: p.targets[k].energyJ,
      protein_g: p.targets[k].proteinG,
      fat_g: p.targets[k].fatG,
      carbohydrate_g: p.targets[k].carbohydrateG,
      fibre_g: p.targets[k].fibreG,
      water_m3: p.targets[k].waterM3,
    })),
    nutrition_plan_pinned_nutrients: p.pinned.map((nutrient_id) => ({ owner_id: owner, plan_id: p.id, nutrient_id })),
  }),
  fromRows(rows) {
    const p = rows.nutrition_plans![0]!;
    const targets = Object.fromEntries(
      (rows.nutrition_plan_targets ?? []).map((t) => [
        t.day_kind,
        { energyJ: Number(t.energy_j), proteinG: Number(t.protein_g), fatG: Number(t.fat_g), carbohydrateG: Number(t.carbohydrate_g), fibreG: Number(t.fibre_g), waterM3: num(t.water_m3) },
      ]),
    ) as PlanTargets;
    return {
      id: String(p.id),
      effectiveFrom: String(p.effective_from).slice(0, 10),
      phase: p.phase as Phase,
      rateKgPerWeek: Number(p.rate_kg_per_week),
      status: p.status as NutritionPlan['status'],
      energyFloorJ: Number(p.energy_floor_j),
      lossLineKgPerWeek: Number(p.loss_line_kg_per_week),
      confirmed: p.confirmed_at == null ? null : { at: String(p.confirmed_at), energyFloorJ: Number(p.confirmed_energy_floor_j), lossKgPerWeek: Number(p.confirmed_loss_kg_per_week) },
      proposedBy: str(p.proposed_by),
      createdAt: String(p.created_at),
      targets,
      pinned: (rows.nutrition_plan_pinned_nutrients ?? []).map((r) => r.nutrient_id as NutrientId).sort((a, b) => NUTRIENT_IDS.indexOf(a) - NUTRIENT_IDS.indexOf(b)),
    };
  },
};

export interface DayStatus {
  day: string;
  kind: DayKind;
  complete: boolean;
  utcOffsetMin: number;
}

export const dayStatusAggregate: AggregateDef<DayStatus> = {
  name: 'day_status',
  root: 'day_statuses',
  children: [],
  keep: [],
  keyOf: (d) => ({ day: d.day }),
  toRows: (owner, d) => ({ day_statuses: [{ owner_id: owner, day: d.day, kind: d.kind, complete: d.complete, utc_offset_min: d.utcOffsetMin }] }),
  fromRows: (rows) => {
    const d = rows.day_statuses![0]!;
    return { day: String(d.day).slice(0, 10), kind: d.kind as DayKind, complete: bool(d.complete), utcOffsetMin: Number(d.utc_offset_min) };
  },
};

export interface WaterEntry {
  id: string;
  at: string;
  volumeM3: number;
}

export const waterEntryAggregate: AggregateDef<WaterEntry> = {
  name: 'water_entry',
  root: 'water_entries',
  children: [],
  keep: [],
  keyOf: (w) => ({ id: w.id }),
  toRows: (owner, w) => ({ water_entries: [{ owner_id: owner, id: w.id, at: w.at, utc_offset_min: offsetOf(w.at), volume_m3: w.volumeM3 }] }),
  fromRows: (rows) => {
    const w = rows.water_entries![0]!;
    return { id: String(w.id), at: isoAtOffset(String(w.at), Number(w.utc_offset_min)), volumeM3: Number(w.volume_m3) };
  },
};

export interface MealSlot {
  id: string;
  name: string;
  usualTime: string | null;
  position: string;
  /** The slot's meal-logging reminder (X-11), local HH:MM; null = off. */
  reminderTime: string | null;
}

export const mealSlotAggregate: AggregateDef<MealSlot> = {
  name: 'meal_slot',
  root: 'meal_slots',
  children: [],
  keep: ['archived_at'],
  keyOf: (m) => ({ id: m.id }),
  toRows: (owner, m) => ({ meal_slots: [{ owner_id: owner, id: m.id, name: m.name, usual_time: timeCol(m.usualTime), position: m.position, reminder_time: timeCol(m.reminderTime), archived_at: null }] }),
  fromRows: (rows) => {
    const m = rows.meal_slots![0]!;
    return { id: String(m.id), name: String(m.name), usualTime: hhmm(m.usual_time), position: String(m.position), reminderTime: hhmm(m.reminder_time) };
  },
};

// ── body ──────────────────────────────────────────────────────────────────────

export interface BodyFatReading {
  id: string;
  at: string;
  fraction: number;
  methodId: string;
  sourceId: string;
  externalId: string | null;
  note: string;
}

export const bodyFatAggregate: AggregateDef<BodyFatReading> = {
  name: 'body_fat_reading',
  root: 'body_fat_readings',
  children: [],
  keep: [],
  keyOf: (b) => ({ id: b.id }),
  toRows: (owner, b) => ({
    body_fat_readings: [{ owner_id: owner, id: b.id, at: b.at, utc_offset_min: offsetOf(b.at), fraction: b.fraction, method_id: b.methodId, source_id: b.sourceId, external_id: b.externalId, note: b.note }],
  }),
  fromRows: (rows) => {
    const b = rows.body_fat_readings![0]!;
    return { id: String(b.id), at: isoAtOffset(String(b.at), Number(b.utc_offset_min)), fraction: Number(b.fraction), methodId: String(b.method_id), sourceId: String(b.source_id), externalId: str(b.external_id), note: String(b.note ?? '') };
  },
};

export type Side = 'none' | 'left' | 'right';
export type Pose = 'none' | 'relaxed' | 'flexed';

export interface CircumferenceReading {
  id: string;
  at: string;
  siteId: string;
  side: Side;
  pose: Pose;
  lengthM: number;
  sourceId: string;
  note: string;
}

export const circumferenceAggregate: AggregateDef<CircumferenceReading> = {
  name: 'circumference_reading',
  root: 'circumference_readings',
  children: [],
  keep: [],
  keyOf: (c) => ({ id: c.id }),
  toRows: (owner, c) => ({
    circumference_readings: [{ owner_id: owner, id: c.id, at: c.at, utc_offset_min: offsetOf(c.at), site_id: c.siteId, side: c.side, pose: c.pose, length_m: c.lengthM, source_id: c.sourceId, note: c.note }],
  }),
  fromRows: (rows) => {
    const c = rows.circumference_readings![0]!;
    return {
      id: String(c.id),
      at: isoAtOffset(String(c.at), Number(c.utc_offset_min)),
      siteId: String(c.site_id),
      side: c.side as Side,
      pose: c.pose as Pose,
      lengthM: Number(c.length_m),
      sourceId: String(c.source_id),
      note: String(c.note ?? ''),
    };
  },
};

export interface CycleMarker {
  id: string;
  day: string;
  flowId: string;
  sourceId: string;
  externalId: string | null;
}

export const cycleMarkerAggregate: AggregateDef<CycleMarker> = {
  name: 'cycle_marker',
  root: 'cycle_markers',
  children: [],
  keep: [],
  keyOf: (c) => ({ id: c.id }),
  toRows: (owner, c) => ({ cycle_markers: [{ owner_id: owner, id: c.id, day: c.day, flow_id: c.flowId, source_id: c.sourceId, external_id: c.externalId }] }),
  fromRows: (rows) => {
    const c = rows.cycle_markers![0]!;
    return { id: String(c.id), day: String(c.day).slice(0, 10), flowId: String(c.flow_id), sourceId: String(c.source_id), externalId: str(c.external_id) };
  },
};

export interface BodyPhoto {
  id: string;
  at: string;
  poseId: string;
  width: number;
  height: number;
  /** Which of the user's keys encrypted it (aes-256-gcm, O-6 (b)). */
  keyId: string;
}

/** The private bucket path of a photo: `<owner>/<id>.jpg` (a CHECK holds it). */
export const bodyPhotoPath = (owner: string, id: string) => `${owner}/${id}.jpg`;

export const bodyPhotoAggregate: AggregateDef<BodyPhoto> = {
  name: 'body_photo',
  root: 'body_photos',
  children: [],
  keep: [],
  keyOf: (p) => ({ id: p.id }),
  toRows: (owner, p) => ({
    body_photos: [
      { owner_id: owner, id: p.id, at: p.at, utc_offset_min: offsetOf(p.at), pose_id: p.poseId, storage_path: bodyPhotoPath(owner, p.id), width: p.width, height: p.height, cipher: 'aes-256-gcm', key_id: p.keyId },
    ],
  }),
  fromRows: (rows) => {
    const p = rows.body_photos![0]!;
    return { id: String(p.id), at: isoAtOffset(String(p.at), Number(p.utc_offset_min)), poseId: String(p.pose_id), width: Number(p.width), height: Number(p.height), keyId: String(p.key_id) };
  },
};

// ── sleep ─────────────────────────────────────────────────────────────────────

export interface SleepVital {
  vitalId: VitalId;
  value: number;
  method: 'computed_from_samples' | 'source_reported';
}

export interface SleepSession {
  id: string;
  /** Start and end with their own offsets (the waking offset decides the day). */
  startAt: string;
  endAt: string;
  isMain: boolean;
  mainMarkedByUser: boolean;
  inBedAt: string | null;
  outOfBedAt: string | null;
  reported: { trySleepAt: string | null; awakenings: number | null; awakeS: number | null };
  segments: { start: string; end: string; stage: SleepStage }[];
  vitals: SleepVital[];
  tags: { tagId: string; state: 'added' | 'removed' }[];
  sourceId: string;
  externalId: string | null;
}

export const sleepSessionAggregate: AggregateDef<SleepSession> = {
  name: 'sleep_session',
  root: 'sleep_sessions',
  children: ['sleep_segments', 'sleep_session_vitals', 'sleep_session_tags'],
  keep: [],
  keyOf: (s) => ({ id: s.id }),
  toRows: (owner, s) => ({
    sleep_sessions: [
      {
        owner_id: owner,
        id: s.id,
        start_at: s.startAt,
        start_offset_min: offsetOf(s.startAt),
        end_at: s.endAt,
        end_offset_min: offsetOf(s.endAt),
        is_main: s.isMain,
        main_marked_by_user: s.mainMarkedByUser,
        in_bed_at: s.inBedAt,
        out_of_bed_at: s.outOfBedAt,
        reported_try_sleep_at: s.reported.trySleepAt,
        reported_awakenings: s.reported.awakenings,
        reported_awake_s: s.reported.awakeS,
        source_id: s.sourceId,
        external_id: s.externalId,
      },
    ],
    // Segment keys are their start instants: normalized so a re-save of the same segment is the same key.
    sleep_segments: s.segments.map((g) => ({ owner_id: owner, session_id: s.id, start_at: canonicalInstant(g.start), end_at: canonicalInstant(g.end), stage_id: g.stage })),
    sleep_session_vitals: s.vitals.map((v) => ({ owner_id: owner, session_id: s.id, vital_id: v.vitalId, value: v.value, method: v.method })),
    sleep_session_tags: s.tags.map((t) => ({ owner_id: owner, session_id: s.id, tag_id: t.tagId, state: t.state })),
  }),
  fromRows(rows) {
    const s = rows.sleep_sessions![0]!;
    const so = Number(s.start_offset_min);
    const eo = Number(s.end_offset_min);
    const at = (v: unknown, o: number) => (v == null ? null : isoAtOffset(String(v), o));
    return {
      id: String(s.id),
      startAt: isoAtOffset(String(s.start_at), so),
      endAt: isoAtOffset(String(s.end_at), eo),
      isMain: bool(s.is_main),
      mainMarkedByUser: bool(s.main_marked_by_user),
      inBedAt: at(s.in_bed_at, so),
      outOfBedAt: at(s.out_of_bed_at, eo),
      reported: { trySleepAt: at(s.reported_try_sleep_at, so), awakenings: num(s.reported_awakenings), awakeS: num(s.reported_awake_s) },
      segments: [...(rows.sleep_segments ?? [])]
        .sort((a, b) => Date.parse(String(a.start_at)) - Date.parse(String(b.start_at)))
        .map((g) => ({ start: canonicalInstant(String(g.start_at)), end: canonicalInstant(String(g.end_at)), stage: g.stage_id as SleepStage })),
      vitals: (rows.sleep_session_vitals ?? []).map((v) => ({ vitalId: v.vital_id as VitalId, value: Number(v.value), method: v.method as SleepVital['method'] })).sort((a, b) => a.vitalId.localeCompare(b.vitalId)),
      tags: (rows.sleep_session_tags ?? []).map((t) => ({ tagId: String(t.tag_id), state: t.state as 'added' | 'removed' })).sort((a, b) => a.tagId.localeCompare(b.tagId)),
      sourceId: String(s.source_id),
      externalId: str(s.external_id),
    };
  },
};

export interface SleepCheckin {
  day: string;
  at: string;
  rested: number;
  quality: number;
  note: string;
  tags: string[];
}

export const sleepCheckinAggregate: AggregateDef<SleepCheckin> = {
  name: 'sleep_checkin',
  root: 'sleep_checkins',
  children: ['sleep_checkin_tags'],
  keep: [],
  keyOf: (c) => ({ day: c.day }),
  toRows: (owner, c) => ({
    sleep_checkins: [{ owner_id: owner, day: c.day, at: c.at, utc_offset_min: offsetOf(c.at), rested: c.rested, quality: c.quality, note: c.note }],
    sleep_checkin_tags: c.tags.map((tag_id) => ({ owner_id: owner, day: c.day, tag_id })),
  }),
  fromRows: (rows) => {
    const c = rows.sleep_checkins![0]!;
    return {
      day: String(c.day).slice(0, 10),
      at: isoAtOffset(String(c.at), Number(c.utc_offset_min)),
      rested: Number(c.rested),
      quality: Number(c.quality),
      note: String(c.note ?? ''),
      tags: (rows.sleep_checkin_tags ?? []).map((t) => String(t.tag_id)).sort(),
    };
  },
};

// ── lifestyle settings ────────────────────────────────────────────────────────

export interface LifestyleSettings {
  dietType: string | null;
  calcBasis: 'female' | 'male' | null;
  activityFactor: number | null;
  stepTarget: number | null;
  sleepNeedS: number | null;
  measurementCadenceDays: number | null;
  hideNumbers: boolean;
  glassM3: number | null;
  bottleM3: number | null;
  proteinPerMealG: number | null;
  rateWindowDays: 14 | 28;
  cycleMarkersEnabled: boolean;
  workoutMakesTrainingDay: boolean;
  /** The nutrient reference set day totals are shown against (D-8; ICMR-NIN 2020 unless chosen). */
  referenceSet: ReferenceSet;
  /** ISO weekdays, Monday = 1. */
  workDays: number[];
  trackedSites: { siteId: string; side: Side; pose: Pose }[];
  sourcePreferences: { dataKind: string; sourceId: string }[];
  reminders: { kind: string; enabled: boolean; localTime: string | null }[];
}

export const lifestyleSettingsAggregate: AggregateDef<LifestyleSettings> = {
  name: 'lifestyle_settings',
  root: 'lifestyle_settings',
  children: ['work_days', 'tracked_sites', 'source_preferences', 'reminder_settings'],
  keep: [],
  keyOf: () => ({}),
  toRows: (owner, s) => ({
    lifestyle_settings: [
      {
        owner_id: owner,
        diet_type: s.dietType,
        calc_basis: s.calcBasis,
        activity_factor: s.activityFactor,
        step_target: s.stepTarget,
        sleep_need_s: s.sleepNeedS,
        measurement_cadence_days: s.measurementCadenceDays,
        hide_numbers: s.hideNumbers,
        glass_m3: s.glassM3,
        bottle_m3: s.bottleM3,
        protein_per_meal_g: s.proteinPerMealG,
        rate_window_days: s.rateWindowDays,
        cycle_markers_enabled: s.cycleMarkersEnabled,
        workout_makes_training_day: s.workoutMakesTrainingDay,
        reference_set: s.referenceSet,
      },
    ],
    work_days: s.workDays.map((weekday) => ({ owner_id: owner, weekday })),
    tracked_sites: s.trackedSites.map((t, position) => ({ owner_id: owner, site_id: t.siteId, side: t.side, pose: t.pose, position })),
    source_preferences: s.sourcePreferences.map((p) => ({ owner_id: owner, data_kind: p.dataKind, source_id: p.sourceId })),
    reminder_settings: s.reminders.map((r) => ({ owner_id: owner, kind: r.kind, enabled: r.enabled, local_time: timeCol(r.localTime) })),
  }),
  fromRows(rows: RowSet) {
    const s = rows.lifestyle_settings![0]!;
    return {
      dietType: str(s.diet_type),
      calcBasis: (s.calc_basis as LifestyleSettings['calcBasis']) ?? null,
      activityFactor: num(s.activity_factor),
      stepTarget: num(s.step_target),
      sleepNeedS: num(s.sleep_need_s),
      measurementCadenceDays: num(s.measurement_cadence_days),
      hideNumbers: bool(s.hide_numbers),
      glassM3: num(s.glass_m3),
      bottleM3: num(s.bottle_m3),
      proteinPerMealG: num(s.protein_per_meal_g),
      rateWindowDays: Number(s.rate_window_days) === 28 ? 28 : 14,
      cycleMarkersEnabled: bool(s.cycle_markers_enabled),
      workoutMakesTrainingDay: bool(s.workout_makes_training_day),
      referenceSet: s.reference_set as ReferenceSet,
      workDays: (rows.work_days ?? []).map((w) => Number(w.weekday)).sort((a, b) => a - b),
      trackedSites: [...(rows.tracked_sites ?? [])].sort((a, b) => Number(a.position) - Number(b.position)).map((t) => ({ siteId: String(t.site_id), side: t.side as Side, pose: t.pose as Pose })),
      sourcePreferences: (rows.source_preferences ?? []).map((p) => ({ dataKind: String(p.data_kind), sourceId: String(p.source_id) })).sort((a, b) => a.dataKind.localeCompare(b.dataKind)),
      reminders: (rows.reminder_settings ?? []).map((r) => ({ kind: String(r.kind), enabled: bool(r.enabled), localTime: hhmm(r.local_time) })).sort((a, b) => a.kind.localeCompare(b.kind)),
    };
  },
};

export const LIFESTYLE_AGGREGATES = {
  food: foodAggregate,
  saved_meal: savedMealAggregate,
  daily_stack: dailyStackAggregate,
  food_entry: foodEntryAggregate,
  nutrition_plan: nutritionPlanAggregate,
  day_status: dayStatusAggregate,
  water_entry: waterEntryAggregate,
  meal_slot: mealSlotAggregate,
  body_fat_reading: bodyFatAggregate,
  circumference_reading: circumferenceAggregate,
  cycle_marker: cycleMarkerAggregate,
  body_photo: bodyPhotoAggregate,
  sleep_session: sleepSessionAggregate,
  sleep_checkin: sleepCheckinAggregate,
  lifestyle_settings: lifestyleSettingsAggregate,
} as const;
