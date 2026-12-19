import type { FieldMark } from '../../data/marks';

/**
 * The live marks of a plan's parts (data/marks.ts), for a workout or a template: they have the same
 * child tables. A screen marks what it shows; an agent's change to those rows lights it.
 */
export type PlanKind = 'workout' | 'template';

export function planFields(kind: PlanKind) {
  const inst = `${kind}_exercises`;
  const metrics = `${kind}_exercise_metrics`;
  const types = `${kind}_exercise_set_types`;
  const sets = `${kind}_sets`;
  const fk = `${kind}_exercise_id`;
  return {
    /** Every exercise and set. */
    exercises: [{ tbl: inst }, { tbl: metrics }, { tbl: types }, { tbl: sets }] as FieldMark[],
    /** One exercise and everything in it. */
    exercise: (id: string): FieldMark[] => [{ tbl: inst, key: { id } }, { tbl: metrics, key: { [fk]: id } }, { tbl: types, key: { [fk]: id } }, { tbl: sets, key: { [fk]: id } }],
    /** One exercise's heading: its name and columns. */
    exerciseHead: (id: string): FieldMark[] => [{ tbl: inst, key: { id }, col: 'name' }, { tbl: metrics, key: { [fk]: id } }],
    exerciseNote: (id: string): FieldMark => ({ tbl: inst, key: { id }, col: 'note' }),
    set: (id: string): FieldMark => ({ tbl: sets, key: { id } }),
  };
}

/** A workout's own fields. */
export const WORKOUT = {
  name: { tbl: 'workouts', col: 'name' },
  note: { tbl: 'workouts', col: 'note' },
  startedAt: { tbl: 'workouts', col: 'started_at' },
  endedAt: { tbl: 'workouts', col: 'ended_at' },
  bodyMassKg: { tbl: 'workouts', col: 'body_mass_kg' },
  records: { tbl: 'workout_records' },
} satisfies Record<string, FieldMark>;

/** A template's own fields. */
export const TEMPLATE = {
  name: { tbl: 'templates', col: 'name' },
  note: { tbl: 'templates', col: 'note' },
} satisfies Record<string, FieldMark>;
