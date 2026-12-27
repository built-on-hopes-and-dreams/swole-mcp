/**
 * Aggregates (build spec §7.2, §10.1): a root table and its child tables read and written as one
 * domain object, the shape every screen, stat and command works with. `fromRows` builds the domain
 * object from stored rows; `toRows` turns one back into rows. `Tx.put(aggregate, before, after)` diffs
 * the rows and writes only what changed, so an aggregate is never rewritten whole.
 *
 * Rows here are written rows: every write column (schema.gen.ts `write`), owner included. Positions
 * of fractional lists come from the previous rows (`prev`), so a saved list rewrites only what moved.
 */
import type { WorkoutMedia } from '../workout-media.ts';
import { WEEKDAYS, type Weekday } from '../calendar.ts';
import { metric, type MetricId } from '../metrics.ts';
import { CATEGORIES, EQUIPMENT, type Exercise, type CustomExercise, type ExercisePref } from '../exercises.ts';
import type { Routine } from '../routines.ts';
import type { Progression } from '../progression.ts';
import { SET_TYPES, type SetCountChoices, type SetTypeId } from '../set-types.ts';
import { PRIVACY_KINDS, SOCIAL_NOTIFICATION_KINDS, type PrivacySettings, type Share } from '../social.ts';
import type { Template, TemplateExercise } from '../templates.ts';
import type { Timer } from '../timers.ts';
import type { QuantityId, UnitPrefs } from '../units.ts';
import { METRIC_IDS, type Workout, type WorkoutExercise, type WorkoutRecord } from '../workout.ts';
import { derivedUuid } from './ids.ts';
import { assignPositions, byPosition } from './positions.ts';
import { OWNED_TABLES, type OwnedTable } from './registry.ts';
import { SCHEMA } from './schema.gen.ts';
import { sameCell, type Rec } from './sql.ts';
import { LIFESTYLE_AGGREGATES } from './lifestyle-aggregates.ts';

/** Rows by table. */
export type RowSet = Record<string, Rec[]>;

export interface AggregateDef<D = unknown> {
  name: string;
  root: string;
  /** Child tables, in rank order. */
  children: readonly string[];
  /** Root columns the domain doesn't model: kept from the stored root on a put (archive state, catalogue fields). */
  keep: readonly string[];
  /** The root's key (owner left out). */
  keyOf(d: D): Rec;
  toRows(owner: string, d: D, prev: RowSet): RowSet;
  fromRows(rows: RowSet): D;
}

const defineAggregate = <D>(a: AggregateDef<D>): AggregateDef<D> => a;

// ── helpers ───────────────────────────────────────────────────────────────────

export { offsetOf, isoAtOffset } from './time.ts';
export * from './lifestyle-aggregates.ts';
import { canonicalInstant, offsetOf, isoAtOffset } from './time.ts';

/** The metric columns of a set table, in bit order. */
export const metricColumn = (m: MetricId) => `m_${m}`;
export const metricBit = (m: MetricId) => 2 ** METRIC_IDS.indexOf(m);
export const metricMask = (ms: readonly MetricId[]) => ms.reduce((a, m) => a + metricBit(m), 0);
const quantityOf = (m: MetricId) => metric(m).quantity as QuantityId | 'count';

const valuesToColumns = (values: Partial<Record<MetricId, number>>): Rec => Object.fromEntries(METRIC_IDS.map((m) => [metricColumn(m), values[m] ?? null]));
const valuesFromColumns = (r: Rec, metrics: readonly MetricId[]): Partial<Record<MetricId, number>> => {
  const out: Partial<Record<MetricId, number>> = {};
  for (const m of metrics) if (r[metricColumn(m)] != null) out[m] = Number(r[metricColumn(m)]);
  return out;
};

/** Vocabulary order (the order the app lists them in), for sets stored without an order. */
const byVocab = (list: readonly { id: string }[]) => {
  const at = new Map(list.map((x, i) => [x.id, i]));
  return (a: string, b: string) => (at.get(a) ?? 999) - (at.get(b) ?? 999) || a.localeCompare(b);
};

const SET_TYPE_ORDER = new Map(SET_TYPES.map((t, i) => [t.id as string, i]));
const bySetTypeOrder = (a: string, b: string) => (SET_TYPE_ORDER.get(a) ?? 99) - (SET_TYPE_ORDER.get(b) ?? 99);

const prevPositions = (rows: readonly Rec[] | undefined) => new Map((rows ?? []).map((r) => [String(r.id), String(r.position)]));
const sortedByPosition = (rows: readonly Rec[]) => [...rows].sort((a, b) => byPosition(a as { position: string; id: string }, b as { position: string; id: string }));
const groupBy = (rows: readonly Rec[], col: string) => {
  const m = new Map<string, Rec[]>();
  for (const r of rows) (m.get(String(r[col])) ?? m.set(String(r[col]), []).get(String(r[col]))!).push(r);
  return m;
};

const WEEKDAY_NUMBER = new Map(WEEKDAYS.map((d, i) => [d, i + 1]));
const weekdayOfNumber = (n: number) => WEEKDAYS[n - 1] as Weekday;

// ── the plan shape (templates and workouts share it) ──────────────────────────

type PlanTables = { exercises: string; metrics: string; setTypes: string; sets: string; parent: string; instance: string };
const TEMPLATE_TABLES: PlanTables = {
  exercises: 'template_exercises',
  metrics: 'template_exercise_metrics',
  setTypes: 'template_exercise_set_types',
  sets: 'template_sets',
  parent: 'template_id',
  instance: 'template_exercise_id',
};
const WORKOUT_TABLES: PlanTables = {
  exercises: 'workout_exercises',
  metrics: 'workout_exercise_metrics',
  setTypes: 'workout_exercise_set_types',
  sets: 'workout_sets',
  parent: 'workout_id',
  instance: 'workout_exercise_id',
};

function planToRows(owner: string, parentId: string, exercises: readonly WorkoutExercise[], prev: RowSet, t: PlanTables, workout: { offset: number } | null): RowSet {
  const out: RowSet = { [t.exercises]: [], [t.metrics]: [], [t.setTypes]: [], [t.sets]: [] };
  const exPos = assignPositions(
    exercises.map((e) => e.id),
    prevPositions(prev[t.exercises]),
  );
  const prevSets = prevPositions(prev[t.sets]);
  exercises.forEach((e, i) => {
    const mask = metricMask(e.metrics);
    out[t.exercises]!.push({
      owner_id: owner,
      id: e.id,
      [t.parent]: parentId,
      position: exPos[i],
      exercise_id: e.exerciseId,
      name: e.name,
      note: e.note,
      metric_mask: mask,
      superset_id: e.supersetId,
      ...(workout ? { template_exercise_id: e.templateExerciseId, progression: e.progression } : {}),
    });
    e.metrics.forEach((m, j) =>
      out[t.metrics]!.push({
        owner_id: owner,
        [t.instance]: e.id,
        [t.parent]: parentId,
        metric_id: m,
        quantity_id: quantityOf(m),
        position: j,
        display_unit_id: e.display[m] ?? null,
      }),
    );
    for (const st of e.setTypes) out[t.setTypes]!.push({ owner_id: owner, [t.instance]: e.id, [t.parent]: parentId, set_type_id: st });
    const setPos = assignPositions(
      e.sets.map((s) => s.id),
      prevSets,
    );
    e.sets.forEach((s, j) =>
      out[t.sets]!.push({
        owner_id: owner,
        id: s.id,
        [t.parent]: parentId,
        [t.instance]: e.id,
        position: setPos[j],
        set_type_id: s.type,
        metric_mask: mask,
        ...valuesToColumns(s.values),
        rest_s: s.restSec,
        note: s.note,
        superset_position: s.turn,
        ...(workout ? { done_at: s.doneAt, template_set_id: s.templateSetId } : {}),
      }),
    );
  });
  return out;
}

function planFromRows(rows: RowSet, t: PlanTables, workout: { offset: number } | null): WorkoutExercise[] {
  const metrics = groupBy(rows[t.metrics] ?? [], t.instance);
  const setTypes = groupBy(rows[t.setTypes] ?? [], t.instance);
  const sets = groupBy(rows[t.sets] ?? [], t.instance);
  return sortedByPosition(rows[t.exercises] ?? []).map((e) => {
    const id = String(e.id);
    const cols = [...(metrics.get(id) ?? [])].sort((a, b) => Number(a.position) - Number(b.position));
    const ms = cols.map((c) => c.metric_id as MetricId);
    return {
      id,
      exerciseId: String(e.exercise_id),
      name: String(e.name),
      metrics: ms,
      setTypes: (setTypes.get(id) ?? []).map((r) => String(r.set_type_id)).sort(bySetTypeOrder) as SetTypeId[],
      display: Object.fromEntries(cols.filter((c) => c.display_unit_id != null).map((c) => [c.metric_id, c.display_unit_id])) as WorkoutExercise['display'],
      note: String(e.note ?? ''),
      templateExerciseId: workout ? ((e.template_exercise_id as string | null) ?? null) : null,
      supersetId: (e.superset_id as string | null) ?? null,
      progression: workout ? ((e.progression as WorkoutExercise['progression']) ?? null) : null,
      sets: sortedByPosition(sets.get(id) ?? []).map((s) => ({
        id: String(s.id),
        type: s.set_type_id as SetTypeId,
        values: valuesFromColumns(s, ms),
        restSec: (s.rest_s as number | null) ?? null,
        note: String(s.note ?? ''),
        doneAt: workout && s.done_at != null ? isoAtOffset(String(s.done_at), workout.offset) : null,
        templateSetId: workout ? ((s.template_set_id as string | null) ?? null) : null,
        turn: (s.superset_position as string | null) ?? null,
      })),
    };
  });
}

// ── aggregates ────────────────────────────────────────────────────────────────

export const workoutAggregate = defineAggregate<Workout>({
  name: 'workout',
  root: 'workouts',
  children: ['workout_exercises', 'workout_exercise_metrics', 'workout_exercise_set_types', 'workout_sets', 'workout_records', 'workout_companions'],
  keep: [],
  keyOf: (w) => ({ id: w.id }),
  toRows(owner, w, prev) {
    const offset = offsetOf(w.startedAt);
    const rows = planToRows(owner, w.id, w.exercises, prev, WORKOUT_TABLES, { offset });
    rows.workouts = [
      {
        owner_id: owner,
        id: w.id,
        name: w.name,
        note: w.note,
        started_at: w.startedAt,
        utc_offset_min: offset,
        ended_at: w.endedAt,
        template_id: w.templateId,
        template_version: w.templateVersion == null ? null : Number(w.templateVersion),
        routine_id: w.scheduled?.routineId ?? null,
        routine_occurrence: w.scheduled?.occurrence ?? null,
        body_mass_kg: w.bodyMassKg,
        body_mass_weigh_in_id: w.bodyMassWeighInId,
        audience: w.audience,
        updated_at: w.updatedAt,
      },
    ];
    rows.workout_records = w.records.map((r) => ({
      owner_id: owner,
      id: recordId(w.id, r),
      workout_id: w.id,
      workout_exercise_id: r.exerciseInstanceId,
      set_id: r.setId,
      exercise_id: r.exerciseId,
      perf_metric_id: r.kind,
      value: r.value,
      rank: r.rank,
    }));
    rows.workout_companions = w.companions.map((c) => ({ owner_id: owner, workout_id: w.id, companion_id: c }));
    return rows;
  },
  fromRows(rows) {
    const w = rows.workouts![0]!;
    const offset = Number(w.utc_offset_min);
    const at = (v: unknown) => (v == null ? null : isoAtOffset(String(v), offset));
    return {
      id: String(w.id),
      name: String(w.name),
      note: String(w.note ?? ''),
      templateId: (w.template_id as string | null) ?? null,
      templateVersion: w.template_version == null ? null : String(w.template_version),
      scheduled: w.routine_id == null ? null : { routineId: String(w.routine_id), occurrence: Number(w.routine_occurrence) },
      startedAt: at(w.started_at)!,
      endedAt: at(w.ended_at),
      bodyMassKg: w.body_mass_kg == null ? null : Number(w.body_mass_kg),
      bodyMassWeighInId: (w.body_mass_weigh_in_id as string | null) ?? null,
      audience: w.audience as Workout['audience'],
      companions: (rows.workout_companions ?? []).map((c) => String(c.companion_id)).sort(),
      updatedAt: at(w.updated_at)!,
      exercises: planFromRows(rows, WORKOUT_TABLES, { offset }),
      records: (rows.workout_records ?? [])
        .map(
          (r): WorkoutRecord => ({
            exerciseInstanceId: String(r.workout_exercise_id),
            setId: (r.set_id as string | null) ?? null,
            exerciseId: String(r.exercise_id),
            kind: String(r.perf_metric_id),
            value: Number(r.value),
            rank: Number(r.rank),
          }),
        )
        .sort((a, b) => a.exerciseInstanceId.localeCompare(b.exerciseInstanceId) || (a.setId ?? '').localeCompare(b.setId ?? '') || a.kind.localeCompare(b.kind)),
    };
  },
});

/** A medal's id: one per instance, set (or session) and measure (ADR 0024 events). */
export const recordId = (workoutId: string, r: Pick<WorkoutRecord, 'exerciseInstanceId' | 'setId' | 'kind'>) =>
  derivedUuid('record', workoutId, r.exerciseInstanceId, r.setId ?? 'session', r.kind);

export const templateAggregate = defineAggregate<Template>({
  name: 'template',
  root: 'templates',
  children: ['template_exercises', 'template_exercise_metrics', 'template_exercise_set_types', 'template_sets'],
  keep: ['archived_at'],
  keyOf: (t) => ({ id: t.id }),
  toRows(owner, t, prev) {
    const rows = planToRows(owner, t.id, t.exercises, prev, TEMPLATE_TABLES, null);
    rows.templates = [{ owner_id: owner, id: t.id, name: t.name, note: t.note, created_at: t.createdAt, updated_at: t.updatedAt, archived_at: null }];
    return rows;
  },
  fromRows(rows) {
    const t = rows.templates![0]!;
    return {
      id: String(t.id),
      name: String(t.name),
      note: String(t.note ?? ''),
      createdAt: canonicalInstant(String(t.created_at)),
      updatedAt: canonicalInstant(String(t.updated_at)),
      exercises: planFromRows(rows, TEMPLATE_TABLES, null) as TemplateExercise[],
    };
  },
});

export const routineAggregate = defineAggregate<Routine>({
  name: 'routine',
  root: 'routines',
  children: ['routine_weekly_days', 'routine_rotation_days', 'routine_rotation_steps', 'routine_history'],
  keep: ['archived_at'],
  keyOf: (r) => ({ id: r.id }),
  toRows(owner, r) {
    const base = { owner_id: owner, routine_id: r.id };
    return {
      routines: [
        {
          owner_id: owner,
          id: r.id,
          name: r.name,
          note: r.note,
          schedule_kind: r.schedule.kind,
          missed_policy: r.missedPolicy,
          start_date: r.startDate,
          end_date: r.endDate,
          time_zone: r.timeZone,
          reminder_time: r.reminder?.time ?? null,
          plan_from: r.planFrom,
          ended_at: r.endedAt,
          created_at: r.createdAt,
          updated_at: r.updatedAt,
          archived_at: null,
        },
      ],
      routine_weekly_days:
        r.schedule.kind === 'weekly'
          ? Object.entries(r.schedule.days).map(([d, t]) => ({ ...base, schedule_kind: 'weekly', weekday: WEEKDAY_NUMBER.get(d as Weekday), template_id: t }))
          : [],
      routine_rotation_days: r.schedule.kind === 'rotation' ? r.schedule.days.map((d) => ({ ...base, schedule_kind: 'rotation', weekday: WEEKDAY_NUMBER.get(d) })) : [],
      routine_rotation_steps: r.schedule.kind === 'rotation' ? r.schedule.sequence.map((t, i) => ({ ...base, schedule_kind: 'rotation', step: i, template_id: t })) : [],
      routine_history: r.history.map((h, i) => ({ ...base, ordinal: i, date: h.date, template_id: h.templateId, status: h.status })),
    };
  },
  fromRows(rows) {
    const r = rows.routines![0]!;
    const time = (v: unknown) => (v == null ? null : canonicalInstant(String(v)));
    const weekly = [...(rows.routine_weekly_days ?? [])].sort((a, b) => Number(a.weekday) - Number(b.weekday));
    return {
      id: String(r.id),
      name: String(r.name),
      note: String(r.note ?? ''),
      schedule:
        r.schedule_kind === 'weekly'
          ? { kind: 'weekly', days: Object.fromEntries(weekly.map((d) => [weekdayOfNumber(Number(d.weekday)), String(d.template_id)])) }
          : {
              kind: 'rotation',
              days: [...(rows.routine_rotation_days ?? [])].sort((a, b) => Number(a.weekday) - Number(b.weekday)).map((d) => weekdayOfNumber(Number(d.weekday))),
              sequence: [...(rows.routine_rotation_steps ?? [])].sort((a, b) => Number(a.step) - Number(b.step)).map((s) => String(s.template_id)),
            },
      missedPolicy: r.missed_policy as Routine['missedPolicy'],
      startDate: String(r.start_date),
      endDate: (r.end_date as string | null) ?? null,
      timeZone: String(r.time_zone),
      reminder: r.reminder_time == null ? null : { time: String(r.reminder_time).slice(0, 5) },
      planFrom: (r.plan_from as string | null) ?? null,
      history: [...(rows.routine_history ?? [])]
        .sort((a, b) => Number(a.ordinal) - Number(b.ordinal))
        .map((h) => ({ date: String(h.date), templateId: String(h.template_id), status: h.status as 'done' | 'missed' | 'skipped' })),
      endedAt: time(r.ended_at),
      createdAt: time(r.created_at)!,
      updatedAt: time(r.updated_at)!,
    } as Routine;
  },
});

/** An exercise, the catalogue's or your own. Catalogue rows are written by seeds only. */
export const exerciseAggregate = defineAggregate<Exercise & { updatedAt?: string | null }>({
  name: 'exercise',
  root: 'exercises',
  children: ['exercise_aliases', 'exercise_muscles', 'exercise_category_links', 'exercise_equipment', 'exercise_metrics', 'exercise_set_types'],
  keep: ['archived_at', 'catalog_rev', 'image_path', 'replaced_by_id'],
  keyOf: (e) => ({ id: e.id }),
  toRows(owner, e) {
    const base = { owner_id: owner, exercise_id: e.id };
    return {
      exercises: [
        {
          owner_id: owner,
          id: e.id,
          name: e.name,
          body_fraction: e.bodyFraction,
          movement_pattern_id: e.movementPattern,
          default_set_count: e.defaultSetCount,
          description: e.description,
          image_path: null,
          forked_from_id: e.forkedFromId,
          replaced_by_id: null,
          catalog_rev: null,
          archived_at: null,
          updated_at: e.updatedAt ?? null,
        },
      ],
      exercise_aliases: [...new Set(e.aliases)].map((alias) => ({ ...base, alias })),
      exercise_muscles: e.muscles.map((m) => ({ ...base, muscle_id: m.slug, share: m.share })),
      exercise_category_links: e.categories.map((c) => ({ ...base, category_id: c })),
      exercise_equipment: e.equipment.map((q) => ({ ...base, equipment_id: q })),
      exercise_metrics: e.metrics.map((m, i) => ({ ...base, metric_id: m, position: i, default_value: e.defaults[m] ?? null })),
      exercise_set_types: e.setTypes.map((s) => ({ ...base, set_type_id: s })),
    };
  },
  fromRows(rows) {
    const e = rows.exercises![0]!;
    const cols = [...(rows.exercise_metrics ?? [])].sort((a, b) => Number(a.position) - Number(b.position));
    const out: Exercise & { updatedAt?: string | null } = {
      id: String(e.id),
      name: String(e.name),
      aliases: (rows.exercise_aliases ?? []).map((a) => String(a.alias)).sort((a, b) => a.localeCompare(b)),
      muscles: (rows.exercise_muscles ?? [])
        .map((m) => ({ slug: String(m.muscle_id), share: Number(m.share) }))
        .sort((a, b) => b.share - a.share || a.slug.localeCompare(b.slug)) as Exercise['muscles'],
      bodyFraction: Number(e.body_fraction),
      categories: (rows.exercise_category_links ?? []).map((c) => String(c.category_id)).sort(byVocab(CATEGORIES)) as Exercise['categories'],
      equipment: (rows.exercise_equipment ?? []).map((q) => String(q.equipment_id)).sort(byVocab(EQUIPMENT)) as Exercise['equipment'],
      movementPattern: e.movement_pattern_id as Exercise['movementPattern'],
      metrics: cols.map((c) => c.metric_id as MetricId),
      setTypes: (rows.exercise_set_types ?? []).map((s) => String(s.set_type_id)).sort(bySetTypeOrder) as SetTypeId[],
      defaultSetCount: Number(e.default_set_count),
      defaults: Object.fromEntries(cols.filter((c) => c.default_value != null).map((c) => [c.metric_id, Number(c.default_value)])),
      description: String(e.description ?? ''),
      imagePath: (e.image_path as string | null) ?? null,
      forkedFromId: (e.forked_from_id as string | null) ?? null,
      ...(e.replaced_by_id ? { replacedBy: String(e.replaced_by_id) } : {}),
    };
    if (e.updated_at != null) out.updatedAt = canonicalInstant(String(e.updated_at));
    return out;
  },
});
export type OwnExercise = CustomExercise;

export const exercisePreferenceAggregate = defineAggregate<ExercisePref>({
  name: 'exercise_preference',
  root: 'exercise_preferences',
  children: ['exercise_preference_units', 'exercise_progressions', 'exercise_progression_sets', 'exercise_timers'],
  keep: [],
  keyOf: (p) => ({ exercise_id: p.exerciseId }),
  toRows(owner, p) {
    return {
      exercise_preferences: [{ owner_id: owner, exercise_id: p.exerciseId, favorite: p.favorite, note: p.note, rest_s: p.restSec }],
      exercise_preference_units: Object.entries(p.units).map(([m, u]) => ({
        owner_id: owner,
        exercise_id: p.exerciseId,
        metric_id: m,
        quantity_id: quantityOf(m as MetricId),
        unit_id: u,
      })),
      ...progressionRows(owner, p),
      exercise_timers: p.timerId ? [{ owner_id: owner, exercise_id: p.exerciseId, timer_id: p.timerId }] : [],
    };
  },
  fromRows(rows) {
    const p = rows.exercise_preferences![0]!;
    return {
      exerciseId: String(p.exercise_id),
      favorite: p.favorite === true || p.favorite === 1,
      note: String(p.note ?? ''),
      units: Object.fromEntries((rows.exercise_preference_units ?? []).map((u) => [String(u.metric_id), String(u.unit_id)])),
      restSec: (p.rest_s as number | null) ?? null,
      progression: progressionFromRows(rows),
      timerId: rows.exercise_timers?.[0] ? String(rows.exercise_timers[0].timer_id) : null,
    };
  },
});

function progressionRows(owner: string, { exerciseId, progression: r }: ExercisePref): RowSet {
  const base = { owner_id: owner, exercise_id: exerciseId };
  if (!r) return { exercise_progressions: [], exercise_progression_sets: [] };
  return {
    exercise_progressions: [{ ...base, climb_metric_id: r.climb, climb_from: r.from, climb_to: r.to, climb_step: r.step, load_step_kg: r.loadStepKg, miss_limit: r.missLimit, deload_percent: r.deloadPercent }],
    exercise_progression_sets: r.sets.map((s, position) => ({ ...base, position, set_type_id: s.type, load_percent: s.loadPercent, climb: s.climb, rest_s: s.restSec })),
  };
}

function progressionFromRows(rows: RowSet): Progression | null {
  const r = rows.exercise_progressions?.[0];
  if (!r) return null;
  const n = (v: unknown) => (v == null ? null : Number(v));
  return {
    climb: r.climb_metric_id as Progression['climb'],
    from: Number(r.climb_from),
    to: n(r.climb_to),
    step: Number(r.climb_step),
    loadStepKg: n(r.load_step_kg),
    missLimit: n(r.miss_limit),
    deloadPercent: n(r.deload_percent),
    sets: [...(rows.exercise_progression_sets ?? [])]
      .sort((a, b) => Number(a.position) - Number(b.position))
      .map((s) => ({ type: s.set_type_id as SetTypeId, loadPercent: n(s.load_percent), climb: n(s.climb), restSec: n(s.rest_s) })),
  };
}

/** A timer of the user's own (ADR 0071). */
export const timerAggregate = defineAggregate<Timer>({
  name: 'timer',
  root: 'timer_presets',
  children: ['timer_checkpoints'],
  keep: [],
  keyOf: (t) => ({ id: t.id }),
  toRows(owner, t) {
    return {
      timer_presets: [{ owner_id: owner, id: t.id, name: t.name, direction: t.direction, duration_s: t.durationSec, lead_s: t.leadSec, every_s: t.everySec, countdown_s: t.countdownSec, created_at: t.createdAt, updated_at: t.updatedAt }],
      timer_checkpoints: t.checkpoints.map((c) => ({ owner_id: owner, timer_id: t.id, at_s: c.atSec, say: c.say })),
    };
  },
  fromRows(rows) {
    const t = rows.timer_presets![0]!;
    const direction = t.direction as Timer['direction'];
    return {
      id: String(t.id),
      name: String(t.name),
      direction,
      durationSec: t.duration_s == null ? null : Number(t.duration_s),
      leadSec: Number(t.lead_s),
      everySec: t.every_s == null ? null : Number(t.every_s),
      countdownSec: Number(t.countdown_s),
      // In the order they are reached.
      checkpoints: (rows.timer_checkpoints ?? []).map((c) => ({ atSec: Number(c.at_s), say: String(c.say ?? '') })).sort((a, b) => (direction === 'up' ? a.atSec - b.atSec : b.atSec - a.atSec)),
      createdAt: canonicalInstant(String(t.created_at)),
      updatedAt: canonicalInstant(String(t.updated_at)),
    };
  },
});

export const shareAggregate = defineAggregate<Share>({
  name: 'share',
  root: 'shares',
  children: [],
  keep: ['archived_at'],
  keyOf: (s) => ({ id: s.id }),
  toRows(owner, s) {
    return {
      shares: [
        {
          owner_id: owner,
          id: s.id,
          kind: s.kind,
          workout_id: s.workoutId,
          workout_exercise_id: s.exerciseInstanceId,
          set_id: s.setId,
          caption: s.caption,
          audience: s.audience,
          include_note: s.includeNote,
          hide_weights: s.hideWeights,
          content_key: s.contentKey,
          created_at: s.createdAt,
          updated_at: s.updatedAt,
          archived_at: null,
        },
      ],
    };
  },
  fromRows(rows) {
    const s = rows.shares![0]!;
    return {
      id: String(s.id),
      kind: s.kind as Share['kind'],
      workoutId: String(s.workout_id),
      exerciseInstanceId: (s.workout_exercise_id as string | null) ?? null,
      setId: (s.set_id as string | null) ?? null,
      caption: String(s.caption ?? ''),
      audience: s.audience as Share['audience'],
      includeNote: s.include_note === true || s.include_note === 1,
      hideWeights: s.hide_weights === true || s.hide_weights === 1,
      contentKey: String(s.content_key ?? ''),
      createdAt: canonicalInstant(String(s.created_at)),
      updatedAt: canonicalInstant(String(s.updated_at)),
    };
  },
});

export const workoutMediaAggregate = defineAggregate<WorkoutMedia>({
  name: 'workout_media',
  root: 'workout_media',
  children: [],
  keep: [],
  keyOf: (m) => ({ id: m.id }),
  toRows: (owner, m) => ({
    workout_media: [
      {
        owner_id: owner,
        id: m.id,
        workout_id: m.workoutId,
        workout_exercise_id: m.exerciseInstanceId,
        set_id: m.setId,
        kind: m.kind,
        width: m.width,
        height: m.height,
        duration_ms: m.durationMs,
        audience: m.audience,
        created_at: m.createdAt,
        uploaded_at: m.uploadedAt,
      },
    ],
  }),
  fromRows: (rows) => mediaOfRow(rows.workout_media![0]!),
});

/** One `workout_media` row as the app reads it. */
export const mediaOfRow = (m: Rec): WorkoutMedia => ({
  id: String(m.id),
  workoutId: String(m.workout_id),
  exerciseInstanceId: (m.workout_exercise_id as string | null) ?? null,
  setId: (m.set_id as string | null) ?? null,
  kind: m.kind as WorkoutMedia['kind'],
  width: Number(m.width),
  height: Number(m.height),
  durationMs: m.duration_ms == null ? null : Number(m.duration_ms),
  audience: m.audience as WorkoutMedia['audience'],
  createdAt: canonicalInstant(String(m.created_at)),
  uploadedAt: m.uploaded_at == null ? null : canonicalInstant(String(m.uploaded_at)),
});

/** The choices in `set_type_counts` rows. */
export const setCountsOf = (rows: readonly Rec[]): SetCountChoices => Object.fromEntries(rows.map((r) => [String(r.set_type_id), r.counts === true || r.counts === 1]));

/** Your own profile as the profile aggregate holds it (body weight is a weigh-in, not a profile field). */
export interface ProfileData {
  username: string | null;
  displayName: string | null;
  avatarPath: string | null;
  providerAvatarUrl: string | null;
  birthDate: string | null;
  sex: 'female' | 'male' | 'unspecified' | null;
  units: UnitPrefs;
  /** Whether a set type counts, for the types the user chose about (ADR 0068). */
  setCounts: SetCountChoices;
  onboardedAt: string | null;
  createdAt: string;
}

export const profileAggregate = defineAggregate<ProfileData>({
  name: 'profile',
  root: 'profiles',
  children: ['unit_preferences', 'set_type_counts'],
  keep: [],
  keyOf: () => ({}),
  toRows(owner, p) {
    return {
      profiles: [
        {
          owner_id: owner,
          username: p.username,
          display_name: p.displayName,
          provider_avatar_url: p.providerAvatarUrl,
          avatar_path: p.avatarPath,
          birth_date: p.birthDate,
          sex: p.sex,
          unit_system: p.units.system,
          onboarded_at: p.onboardedAt,
          created_at: p.createdAt,
        },
      ],
      unit_preferences: Object.entries(p.units.custom ?? {}).map(([q, u]) => ({ owner_id: owner, quantity_id: q, unit_id: u })),
      set_type_counts: Object.entries(p.setCounts).map(([t, counts]) => ({ owner_id: owner, set_type_id: t, counts })),
    };
  },
  fromRows(rows) {
    const p = rows.profiles![0]!;
    return {
      username: (p.username as string | null) ?? null,
      displayName: (p.display_name as string | null) ?? null,
      avatarPath: (p.avatar_path as string | null) ?? null,
      providerAvatarUrl: (p.provider_avatar_url as string | null) ?? null,
      birthDate: (p.birth_date as string | null) ?? null,
      sex: (p.sex as ProfileData['sex']) ?? null,
      units: { system: p.unit_system as UnitPrefs['system'], custom: Object.fromEntries((rows.unit_preferences ?? []).map((u) => [u.quantity_id, u.unit_id])) } as UnitPrefs,
      setCounts: setCountsOf(rows.set_type_counts ?? []),
      onboardedAt: p.onboarded_at == null ? null : canonicalInstant(String(p.onboarded_at)),
      createdAt: canonicalInstant(String(p.created_at)),
    };
  },
});

/** Your privacy and sharing settings with your bio. */
export type PrivacyData = PrivacySettings & { bio: string };

export const privacyAggregate = defineAggregate<PrivacyData>({
  name: 'privacy',
  root: 'privacy_settings',
  children: ['privacy_audiences', 'notification_preferences'],
  keep: [],
  keyOf: () => ({}),
  toRows(owner, s) {
    return {
      privacy_settings: [
        {
          owner_id: owner,
          account_visibility: s.account,
          discoverable: s.discoverable,
          allow_copy: s.allowCopy,
          hide_weights_by_default: s.hideWeightsByDefault,
          leaderboard: s.leaderboard,
          bio: s.bio,
        },
      ],
      privacy_audiences: PRIVACY_KINDS.map((k) => ({ owner_id: owner, privacy_kind: k, audience: s.audiences[k] })),
      notification_preferences: SOCIAL_NOTIFICATION_KINDS.map((k) => ({ owner_id: owner, kind: k, push: s.notify[k] })),
    };
  },
  fromRows(rows) {
    const s = rows.privacy_settings![0]!;
    const b = (v: unknown) => v === true || v === 1;
    return {
      account: s.account_visibility as PrivacySettings['account'],
      discoverable: b(s.discoverable),
      allowCopy: b(s.allow_copy),
      hideWeightsByDefault: b(s.hide_weights_by_default),
      leaderboard: b(s.leaderboard),
      bio: String(s.bio ?? ''),
      audiences: Object.fromEntries((rows.privacy_audiences ?? []).map((a) => [a.privacy_kind, a.audience])) as PrivacySettings['audiences'],
      notify: Object.fromEntries((rows.notification_preferences ?? []).map((n) => [n.kind, b(n.push)])) as PrivacySettings['notify'],
    };
  },
});

export type Side = 'none' | 'left' | 'right';
export type Pose = 'none' | 'relaxed' | 'flexed';

/** One body measurement (ADR 0073): a weight, a height or a tape reading, by its kind (BODY_MEASUREMENTS). */
export interface BodyMeasurement {
  id: string;
  at: string;
  kind: string;
  side: Side;
  pose: Pose;
  /** In the kind's SI unit: kg for the weight, metres for the rest. */
  value: number;
  method: 'scale' | 'manual' | 'estimate';
  sourceId: string;
  externalId: string | null;
  note: string;
}

export const bodyMeasurementAggregate = defineAggregate<BodyMeasurement>({
  name: 'body_measurement',
  root: 'body_measurements',
  children: [],
  keep: [],
  keyOf: (m) => ({ id: m.id }),
  toRows(owner, m) {
    return {
      body_measurements: [
        { owner_id: owner, id: m.id, at: m.at, utc_offset_min: offsetOf(m.at), kind_id: m.kind, side: m.side, pose: m.pose, value: m.value, method: m.method, source_id: m.sourceId, external_id: m.externalId, note: m.note },
      ],
    };
  },
  fromRows(rows) {
    const m = rows.body_measurements![0]!;
    return {
      id: String(m.id),
      at: isoAtOffset(String(m.at), Number(m.utc_offset_min)),
      kind: String(m.kind_id),
      side: m.side as Side,
      pose: m.pose as Pose,
      value: Number(m.value),
      method: m.method as BodyMeasurement['method'],
      sourceId: String(m.source_id),
      externalId: (m.external_id as string | null) ?? null,
      note: String(m.note ?? ''),
    };
  },
});

/** A weight among the body measurements, named as what it is where only weights are meant (trend, sources, friends). */
export type WeighIn = Omit<BodyMeasurement, 'kind' | 'side' | 'pose' | 'value'> & { massKg: number };
export const weighInOf = ({ value, kind: _kind, side: _side, pose: _pose, ...m }: BodyMeasurement): WeighIn => ({ ...m, massKg: value });

export const AGGREGATES = {
  workout: workoutAggregate,
  template: templateAggregate,
  routine: routineAggregate,
  exercise: exerciseAggregate,
  exercise_preference: exercisePreferenceAggregate,
  share: shareAggregate,
  workout_media: workoutMediaAggregate,
  timer: timerAggregate,
  profile: profileAggregate,
  privacy: privacyAggregate,
  body_measurement: bodyMeasurementAggregate,
  ...LIFESTYLE_AGGREGATES,
} as const;
export type AggregateName = keyof typeof AGGREGATES;
export type DomainOf<A extends AggregateName> = (typeof AGGREGATES)[A] extends AggregateDef<infer D> ? D : never;

/** An aggregate's tables, root first then its children in rank order (what a reader of the whole aggregate subscribes to). */
export const aggregateTables = (a: AggregateName): readonly string[] => [AGGREGATES[a].root, ...AGGREGATES[a].children];

/** The aggregate a root table belongs to (for audit summaries). */
export const AGGREGATE_OF_ROOT: Record<string, AggregateName> = Object.fromEntries(Object.entries(AGGREGATES).map(([n, a]) => [a.root, n as AggregateName]));

// ── diffing rows ──────────────────────────────────────────────────────────────

export type RowOp =
  | { op: 'insert'; table: string; row: Rec }
  | { op: 'update'; table: string; key: Rec; patch: Rec }
  | { op: 'delete'; table: string; key: Rec };

const pkOf = (table: string): readonly string[] => (SCHEMA as Record<string, { primaryKey: readonly string[] }>)[table]!.primaryKey;
export const keyOfRow = (table: string, row: Rec): Rec => Object.fromEntries(pkOf(table).map((c) => [c, row[c]]));
const keyText = (table: string, row: Rec) => JSON.stringify(pkOf(table).map((c) => row[c] ?? null));
const writeCols = (table: string): readonly string[] => (SCHEMA as Record<string, { write: readonly string[] }>)[table]!.write;

/** The writes that turn `before` into `after`: inserts, updates of changed columns only, and deletes. */
export function diffRows(before: RowSet, after: RowSet): RowOp[] {
  const ops: RowOp[] = [];
  const tables = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const table of tables) {
    const old = new Map((before[table] ?? []).map((r) => [keyText(table, r), r]));
    const seen = new Set<string>();
    for (const r of after[table] ?? []) {
      const k = keyText(table, r);
      if (seen.has(k)) throw new Error(`${table}: the same key twice (${k})`);
      seen.add(k);
      const o = old.get(k);
      if (!o) {
        ops.push({ op: 'insert', table, row: r });
        continue;
      }
      const patch: Rec = {};
      for (const c of writeCols(table)) if (c in r && !sameCell(table, c, o[c], r[c])) patch[c] = r[c];
      if (Object.keys(patch).length) ops.push({ op: 'update', table, key: keyOfRow(table, r), patch });
    }
    for (const [k, o] of old) if (!seen.has(k)) ops.push({ op: 'delete', table, key: keyOfRow(table, o) });
  }
  return ops;
}

/** Registry entry of an owned table (throws for any other). */
export function registered(table: string): OwnedTable {
  const t = OWNED_TABLES.find((x) => x.name === table);
  if (!t) throw new Error(`${table} is not a registered table`);
  return t;
}
