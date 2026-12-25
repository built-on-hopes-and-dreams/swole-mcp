// Row builders for the SQL tests on the baseline (pg-harness.ts). Each returns SQL for one or more
// inserts, written exactly as a command's writes would be; tests run them inside `Pg.api` units.
import { randomUUID } from 'node:crypto';
import { MUSCLE_SLUGS } from '@swole/shared';

export const CATALOGUE = '00000000-0000-0000-0000-0000000000ca';
/** A test UUID: `u(1)` = 00000000-0000-4000-8000-000000000001. */
export const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const cs = () => randomUUID();
export const q = (v: string) => `'${v.replace(/'/g, "''")}'`;

/** An auth user; the sign-up trigger makes the account and its default rows. */
export const signUp = (...ids: string[]) => `insert into auth.users (id) values ${ids.map((id) => `(${q(id)})`).join(', ')};`;

export const manualSource = (owner: string) => `(select id from app.data_sources where owner_id = ${q(owner)} and kind = 'manual')`;

export const weighIn = (owner: string, id: string, kg = 80, at = '2026-12-19T07:00:00Z') =>
  `insert into app.body_measurements (owner_id, id, at, utc_offset_min, kind_id, value, method, source_id) values (${q(owner)}, ${q(id)}, ${q(at)}, 330, 'weight', ${kg}, 'manual', ${manualSource(owner)});`;

export const ownExercise = (owner: string, id: string, name = 'My lift') =>
  `insert into app.exercises (owner_id, id, name, updated_at) values (${q(owner)}, ${q(id)}, ${q(name)}, now());`;

export const muscle = (i: number) => MUSCLE_SLUGS[i]!;

/** A finished workout with one instance (columns load + reps, mask 9, set type main) and one set. */
export function workout(owner: string, ids: { w: string; we: string; s: string; exercise: string }) {
  const o = q(owner);
  return `
insert into app.workouts (owner_id, id, name, started_at, utc_offset_min, ended_at, updated_at)
  values (${o}, ${q(ids.w)}, 'Push', '2026-12-19T10:00:00Z', 330, '2026-12-19T11:00:00Z', now());
insert into app.workout_exercises (owner_id, id, workout_id, position, exercise_id, name, metric_mask)
  values (${o}, ${q(ids.we)}, ${q(ids.w)}, 'a', ${q(ids.exercise)}, 'My lift', 9);
insert into app.workout_exercise_metrics (owner_id, workout_exercise_id, workout_id, metric_id, quantity_id, position)
  values (${o}, ${q(ids.we)}, ${q(ids.w)}, 'load', 'load', 0), (${o}, ${q(ids.we)}, ${q(ids.w)}, 'reps', 'count', 1);
insert into app.workout_exercise_set_types (owner_id, workout_exercise_id, workout_id, set_type_id)
  values (${o}, ${q(ids.we)}, ${q(ids.w)}, 'main');
${workoutSet(owner, ids, 'a')}`;
}

/** One set of the fixture instance: `values` maps m_* columns to numbers. */
export function workoutSet(owner: string, ids: { w: string; we: string; s: string }, position: string, values: Record<string, number> = { m_load: 100, m_reps: 5 }, type = 'main') {
  const cols = Object.keys(values);
  return `insert into app.workout_sets (owner_id, id, workout_id, workout_exercise_id, position, set_type_id, metric_mask${cols.map((c) => `, ${c}`).join('')})
  values (${q(owner)}, ${q(ids.s)}, ${q(ids.w)}, ${q(ids.we)}, ${q(position)}, ${q(type)}, 9${cols.map((c) => `, ${values[c]}`).join('')});`;
}

export const mealSlot = (owner: string, id: string) =>
  `insert into app.meal_slots (owner_id, id, name, position) values (${q(owner)}, ${q(id)}, 'Breakfast', 'a');`;

/** An own food with revision 1 (basis 100 g). */
export const ownFood = (owner: string, id: string, name = 'Dal') => `
insert into app.foods (owner_id, id, kind, current_revision, source_id, updated_at) values (${q(owner)}, ${q(id)}, 'food', 1, 'own', now());
insert into app.food_revisions (owner_id, food_id, revision, name, basis_amount, basis_unit, created_at, energy_j, protein_g)
  values (${q(owner)}, ${q(id)}, 1, ${q(name)}, 100, 'g', now(), 500000, 9);`;

/** A nutrition plan with all three day kinds at `energyJ` (training and rest) and a fasting target. */
export function plan(
  owner: string,
  id: string,
  o: { status?: 'active' | 'proposed'; phase?: 'cut' | 'maintain' | 'gain'; rate?: number; energyJ?: number; floorJ?: number; lossLine?: number; confirmed?: { floorJ: number; loss: number } } = {},
) {
  const c = o.confirmed;
  return `
insert into app.nutrition_plans (owner_id, id, effective_from, phase, rate_kg_per_week, status, energy_floor_j, loss_line_kg_per_week, confirmed_at, confirmed_energy_floor_j, confirmed_loss_kg_per_week, created_at)
  values (${q(owner)}, ${q(id)}, '2026-12-20', '${o.phase ?? 'maintain'}', ${o.rate ?? 0}, '${o.status ?? 'active'}', ${o.floorJ ?? 6276000}, ${o.lossLine ?? 0.8},
          ${c ? 'now()' : 'null'}, ${c ? c.floorJ : 'null'}, ${c ? c.loss : 'null'}, now());
insert into app.nutrition_plan_targets (owner_id, plan_id, day_kind, energy_j, protein_g, fat_g, carbohydrate_g, fibre_g) values
  (${q(owner)}, ${q(id)}, 'training', ${o.energyJ ?? 10000000}, 150, 70, 250, 35),
  (${q(owner)}, ${q(id)}, 'rest', ${o.energyJ ?? 10000000}, 150, 70, 200, 30),
  (${q(owner)}, ${q(id)}, 'fasting', 2000000, 50, 20, 40, 10);`;
}

export const sleepSession = (owner: string, id: string, start = '2026-12-18T16:30:00Z', end = '2026-12-19T00:30:00Z') =>
  `insert into app.sleep_sessions (owner_id, id, start_at, start_offset_min, end_at, end_offset_min, is_main, source_id)
     values (${q(owner)}, ${q(id)}, ${q(start)}, 330, ${q(end)}, 330, true, ${manualSource(owner)});`;

export const segment = (owner: string, session: string, start: string, end: string, stage = 'asleep') =>
  `insert into app.sleep_segments (owner_id, session_id, start_at, end_at, stage_id) values (${q(owner)}, ${q(session)}, ${q(start)}, ${q(end)}, '${stage}');`;
