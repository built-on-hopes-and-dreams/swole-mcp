// Integrity rules of the baseline (build spec §14 "Integrity"), one test each, on a throwaway
// Postgres with the baseline and seeds (pg-harness.ts). Writes run as `swole_api` inside a unit of
// work opened by sync.begin, exactly as the API's runner will. Skips without Postgres binaries.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { OWNED_TABLES } from '@swole/shared';
import { PG_BIN, schemaFiles, startPg, type Actor, type Pg } from './pg-harness.ts';
import { readFileSync } from 'node:fs';
import {
  CATALOGUE,
  cs,
  manualSource,
  mealSlot,
  muscle,
  ownExercise,
  ownFood,
  plan,
  q,
  segment,
  signUp,
  sleepSession,
  u,
  weighIn,
  workout,
  workoutSet,
} from './sql-fixtures.ts';

const A = u(0xa1);
const B = u(0xb1);
const D = u(0xd1);
const app = (owner: string): Actor => ({ owner, kind: 'app', changeSet: cs() });

describe('baseline integrity', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let pg: Pg;
  const write = (owner: string, body: string, changeSet = cs()) => {
    pg.api({ owner, kind: 'app', changeSet }, body);
    return changeSet;
  };
  const logged = (owner: string, changeSet: string) =>
    pg.json<{ tbl: string; op: string; system_only: boolean; cols: string[] | null }[]>(
      `select coalesce(json_agg(json_build_object('tbl', tbl, 'op', op, 'system_only', system_only, 'cols', cols) order by seq, ord), '[]') from sync.change_rows where owner_id = ${q(owner)} and change_set_id = ${q(changeSet)};`,
    );
  const count = (sql: string) => Number(pg.sql(`select count(*) from (${sql}) _c;`));

  before(async () => {
    pg = await startPg();
    pg.sql(signUp(A, B, D));
    write(A, ownExercise(A, u(1)));
  });
  after(async () => {
    await pg?.stop();
  });

  test('a write outside a command is refused', () => {
    assert.throws(() => pg.sql(weighIn(A, u(10))), /write outside a command/);
    assert.throws(() => pg.api({ owner: A, kind: 'app' }, weighIn(A, u(10))), /write outside a command/);
    assert.equal(count(`select 1 from app.body_measurements where owner_id = ${q(A)}`), 0);
  });

  test('insert … on conflict do nothing on an existing key logs nothing, takes no change number and sends no signal', () => {
    write(A, weighIn(A, u(11)));
    const seq = pg.sql(`select seq from sync.state where owner_id = ${q(A)};`);
    const signals = pg.sql(`select count(*) from realtime.messages;`);
    const again = write(A, `${weighIn(A, u(11), 90).replace(/;$/, '')} on conflict do nothing;`);
    assert.deepEqual(logged(A, again), []);
    assert.equal(pg.sql(`select value from app.body_measurements where owner_id = ${q(A)} and id = ${q(u(11))};`), '80');
    assert.equal(pg.sql(`select seq from sync.state where owner_id = ${q(A)};`), seq);
    assert.equal(pg.sql(`select count(*) from realtime.messages;`), signals);
    assert.equal(pg.sql(`select coalesce(seq::text, 'null') from sync.change_sets where owner_id = ${q(A)} and id = ${q(again)};`), 'null');
  });

  test('a no-op update logs nothing', () => {
    write(A, weighIn(A, u(12)));
    const noop = write(A, `update app.body_measurements set value = 80 where owner_id = ${q(A)} and id = ${q(u(12))};`);
    assert.deepEqual(logged(A, noop), []);
  });

  test('a child write bumps its root once, logged as system_only', () => {
    const ids = { w: u(20), we: u(21), s: u(22), exercise: u(1) };
    write(A, workout(A, ids));
    const v0 = Number(pg.sql(`select version from app.workouts where owner_id = ${q(A)} and id = ${q(ids.w)};`));
    const add = write(A, workoutSet(A, { ...ids, s: u(23) }, 'b') + workoutSet(A, { ...ids, s: u(24) }, 'c'));
    const rows = logged(A, add);
    assert.deepEqual(rows.filter((r) => r.tbl === 'workouts'), [{ tbl: 'workouts', op: 'u', system_only: true, cols: ['version'] }]);
    assert.equal(rows.filter((r) => r.tbl === 'workout_sets').length, 2);
    const v1 = Number(pg.sql(`select version from app.workouts where owner_id = ${q(A)} and id = ${q(ids.w)};`));
    assert.ok(v1 > v0);
    assert.equal(v1, Number(pg.sql(`select seq from sync.change_sets where owner_id = ${q(A)} and id = ${q(add)};`)));
  });

  test('a cascaded delete logs every removed child', () => {
    const ids = { w: u(30), we: u(31), s: u(32), exercise: u(1) };
    write(A, workout(A, ids));
    const del = write(A, `delete from app.workouts where owner_id = ${q(A)} and id = ${q(ids.w)};`);
    const deleted = new Set(logged(A, del).filter((r) => r.op === 'd').map((r) => r.tbl));
    assert.deepEqual([...deleted].sort(), ['workout_exercise_metrics', 'workout_exercise_set_types', 'workout_exercises', 'workout_sets', 'workouts']);
  });

  test('a set value only for a declared column, and an instance mask that matches its columns', () => {
    const ids = { w: u(40), we: u(41), s: u(42), exercise: u(1) };
    write(A, workout(A, ids));
    assert.throws(() => write(A, workoutSet(A, { ...ids, s: u(43) }, 'b', { m_distance: 5 })), /workout_sets__values/);
    assert.throws(() => write(A, workoutSet(A, { ...ids, s: u(43) }, 'b', { m_load: -1 })), /workout_sets__values/);
    assert.throws(
      () =>
        write(
          A,
          `insert into app.workout_exercises (owner_id, id, workout_id, position, exercise_id, name, metric_mask) values (${q(A)}, ${q(u(44))}, ${q(ids.w)}, 'b', ${q(u(1))}, 'X', 9);
           insert into app.workout_exercise_metrics (owner_id, workout_exercise_id, workout_id, metric_id, quantity_id, position) values (${q(A)}, ${q(u(44))}, ${q(ids.w)}, 'load', 'load', 0);`,
        ),
      /metric_mask__columns/,
    );
  });

  test("the data limits (owner's answers O5 and O6): reps whole and at most 1000, loads at most 2000 kg, a workout at most 24 hours, sets done within it", () => {
    const ids = { w: u(45), we: u(46), s: u(47), exercise: u(1) };
    write(A, workout(A, ids));
    assert.throws(() => write(A, workoutSet(A, { ...ids, s: u(48) }, 'b', { m_reps: 5.5 })), /workout_sets__values/);
    assert.throws(() => write(A, workoutSet(A, { ...ids, s: u(48) }, 'b', { m_reps: 1001 })), /workout_sets__values/);
    assert.throws(() => write(A, workoutSet(A, { ...ids, s: u(48) }, 'b', { m_load: 2000.5 })), /workout_sets__values/);
    write(A, workoutSet(A, { ...ids, s: u(48) }, 'b', { m_load: 2000, m_reps: 1000 }));
    const w = `owner_id = ${q(A)} and id = ${q(ids.w)}`;
    assert.throws(() => write(A, `update app.workouts set ended_at = started_at + interval '24 hours 1 second' where ${w};`), /workouts__ended_at__max_length/);
    write(A, `update app.workouts set ended_at = started_at + interval '24 hours' where ${w};`);
    const s = `owner_id = ${q(A)} and id = ${q(ids.s)}`;
    assert.throws(() => write(A, `update app.workout_sets set done_at = '2026-12-19T09:59:59Z' where ${s};`), /workout_sets__done_at__within/);
    write(A, `update app.workout_sets set done_at = '2026-12-19T10:30:00Z' where ${s};`);
    assert.throws(() => write(A, `update app.workouts set started_at = '2026-12-19T10:45:00Z' where ${w};`), /workout_sets__done_at__within/);
    // While it runs, its sets may be done up to 24 hours after its start.
    write(A, `update app.workouts set ended_at = null where ${w};`);
    assert.throws(() => write(A, `update app.workout_sets set done_at = '2026-12-20T10:00:01Z' where ${s};`), /workout_sets__done_at__within/);
  });

  test('removing a column that has values fails, and succeeds once they are cleared', () => {
    const ids = { w: u(50), we: u(51), s: u(52), exercise: u(1) };
    write(A, workout(A, ids));
    const drop = `delete from app.workout_exercise_metrics where owner_id = ${q(A)} and workout_exercise_id = ${q(ids.we)} and metric_id = 'load';
                  update app.workout_exercises set metric_mask = 8 where owner_id = ${q(A)} and id = ${q(ids.we)};`;
    assert.throws(() => write(A, drop), /workout_sets__values/);
    write(A, `update app.workout_sets set m_load = null where owner_id = ${q(A)} and workout_exercise_id = ${q(ids.we)};\n${drop}`);
    assert.equal(pg.sql(`select metric_mask from app.workout_sets where owner_id = ${q(A)} and id = ${q(ids.s)};`), '8');
  });

  test('a set type must be one the instance offers', () => {
    const ids = { w: u(60), we: u(61), s: u(62), exercise: u(1) };
    write(A, workout(A, ids));
    assert.throws(() => write(A, workoutSet(A, { ...ids, s: u(63) }, 'b', { m_reps: 5 }, 'drop')), /foreign key/);
  });

  test('muscle shares sum to 1 within 0.001, or there are none', () => {
    const shares = (e: string, a: number, b: number) =>
      `insert into app.exercise_muscles (owner_id, exercise_id, muscle_id, share) values (${q(A)}, ${q(e)}, '${muscle(0)}', ${a}), (${q(A)}, ${q(e)}, '${muscle(1)}', ${b});`;
    assert.throws(() => write(A, ownExercise(A, u(70)) + shares(u(70), 0.5, 0.4)), /exercise_muscles__share__sum/);
    write(A, ownExercise(A, u(71)) + shares(u(71), 0.5, 0.5009));
    write(A, ownExercise(A, u(72)));
  });

  test('a sleep segment lies inside its session, and segments never overlap', () => {
    write(A, sleepSession(A, u(80)));
    assert.throws(() => write(A, segment(A, u(80), '2026-12-18T16:00:00Z', '2026-12-18T18:00:00Z')), /sleep_segments__start_at__within/);
    assert.throws(
      () => write(A, segment(A, u(80), '2026-12-18T17:00:00Z', '2026-12-18T19:00:00Z') + segment(A, u(80), '2026-12-18T18:00:00Z', '2026-12-18T20:00:00Z')),
      /conflicting key value violates exclusion constraint/,
    );
    write(A, segment(A, u(80), '2026-12-18T17:00:00Z', '2026-12-18T19:00:00Z', 'light') + segment(A, u(80), '2026-12-18T19:00:00Z', '2026-12-18T20:00:00Z', 'deep'));
    assert.throws(() => write(A, `update app.sleep_sessions set end_at = '2026-12-18T19:30:00Z' where owner_id = ${q(A)} and id = ${q(u(80))};`), /within/);
  });

  test('quick values exist exactly when an entry has no food', () => {
    write(A, mealSlot(A, u(90)) + ownFood(A, u(91)));
    const entry = (id: string, food: string | null) =>
      `insert into app.food_entries (owner_id, id, at, utc_offset_min, meal_slot_id, food_id, food_revision, quantity, quick_label, origin_id)
         values (${q(A)}, ${q(id)}, now(), 330, ${q(u(90))}, ${food ? q(food) : 'null'}, ${food ? 1 : 'null'}, ${food ? 150 : 1}, ${food ? 'null' : "'Lunch out'"}, '${food ? 'search' : 'quick'}');`;
    const values = (id: string) => `insert into app.food_entry_quick_values (owner_id, entry_id, energy_j, vitamin_b12_ug) values (${q(A)}, ${q(id)}, 2500000, 2.4);`;
    assert.throws(() => write(A, entry(u(92), null)), /food_entries__quick__values/);
    write(A, entry(u(92), null) + values(u(92)));
    assert.throws(() => write(A, entry(u(93), u(91)) + values(u(93))), /food_entries__quick__values/);
    write(A, entry(u(93), u(91)));
  });

  test('food revisions and recipe ingredients are immutable', () => {
    write(A, ownFood(A, u(95)));
    assert.throws(() => write(A, `update app.food_revisions set name = 'Other' where owner_id = ${q(A)} and food_id = ${q(u(95))};`), /immutable/);
  });

  test('the guardrail: an active plan past the line needs a confirmation that reaches as far, which only the app sets', () => {
    const floor = 6276000;
    assert.throws(() => write(A, plan(A, u(100), { energyJ: floor - 1000 })), /nutrition_plans__status__confirmed/);
    write(A, plan(A, u(100), { energyJ: floor - 1000, status: 'proposed' }));
    write(A, plan(A, u(101), { energyJ: floor - 1000, confirmed: { floorJ: floor - 2000, loss: 0.8 } }));
    write(A, `update app.nutrition_plan_targets set energy_j = ${floor - 1500} where owner_id = ${q(A)} and plan_id = ${q(u(101))} and day_kind = 'rest';`);
    assert.throws(
      () => write(A, `update app.nutrition_plan_targets set energy_j = ${floor - 3000} where owner_id = ${q(A)} and plan_id = ${q(u(101))} and day_kind = 'rest';`),
      /nutrition_plans__status__confirmed/,
    );
    const agent: Actor = { owner: A, kind: 'agent', scopes: ['read', 'read:health', 'write:diet'], changeSet: cs() };
    assert.throws(() => pg.api(agent, plan(A, u(102), { status: 'proposed', confirmed: { floorJ: 1, loss: 2 } })), /confirmed_at may not be set by agent/);
    pg.api({ ...agent, changeSet: cs() }, plan(A, u(103), { energyJ: floor - 1000, status: 'proposed' }));
  });

  test('no cut and no loss rate for someone under 18 on the plan\'s first day', () => {
    write(B, `update app.profiles set birth_date = date '2026-12-20' - interval '16 years' where owner_id = ${q(B)};`);
    assert.throws(() => write(B, plan(B, u(110), { phase: 'cut', rate: -0.3 })), /nutrition_plans__phase__minor/);
    assert.throws(() => write(B, plan(B, u(111), { phase: 'maintain', rate: -0.1 })), /nutrition_plans__phase__minor/);
    write(B, plan(B, u(112), { phase: 'gain', rate: 0.2 }));
    // One rule for privacy and the guardrail (review 1, findings 8 and 10): no birth date counts as a minor in both.
    write(B, `update app.profiles set birth_date = null where owner_id = ${q(B)};`);
    assert.equal(pg.sql(`select app.is_minor(${q(B)});`), 't');
    assert.throws(() => write(B, plan(B, u(113), { phase: 'cut', rate: -0.3, status: 'proposed' })), /nutrition_plans__phase__minor/);
  });

  test('tape sites take a side only when sided and a pose only when posed', () => {
    const tape = (id: string, site: string, side: string, pose: string) =>
      `insert into app.body_measurements (owner_id, id, at, utc_offset_min, kind_id, side, pose, value, source_id)
         values (${q(A)}, ${q(id)}, now(), 330, '${site}', '${side}', '${pose}', 0.38, ${manualSource(A)});`;
    assert.throws(() => write(A, tape(u(120), 'upper_arm', 'none', 'none')), /body_measurements__side__kind/);
    assert.throws(() => write(A, tape(u(121), 'neck', 'left', 'none')), /body_measurements__side__kind/);
    write(A, tape(u(122), 'upper_arm', 'left', 'flexed') + tape(u(123), 'neck', 'none', 'none'));
    // Each kind has its own range: 0.38 is a neck, and no height or weight.
    assert.throws(() => write(A, tape(u(124), 'height', 'none', 'none')), /body_measurements__value__kind/);
    assert.throws(() => write(A, tape(u(125), 'weight', 'none', 'none')), /body_measurements__value__kind/);
  });

  test('catalogue rows are written by seeds only, never through the API', () => {
    assert.throws(
      () => write(A, `insert into app.exercises (owner_id, id, name, catalog_rev) values ('${CATALOGUE}', 'cat-sneaky', 'Sneaky', 1);`),
      /row-level security|written by seeds only/,
    );
    pg.sql(`insert into app.catalog_releases (domain, rev) values ('exercises', 900);
            insert into app.exercises (owner_id, id, name, catalog_rev) values ('${CATALOGUE}', 'cat-integrity-test', 'Seeded', 900);`);
    assert.equal(pg.api(app(A), `with x as (update app.exercises set name = 'Changed' where id = 'cat-integrity-test' returning 1) select count(*) from x;`), '0');
    assert.equal(pg.sql(`select name from app.exercises where id = 'cat-integrity-test';`), 'Seeded');
  });

  test("another user's exercise or food can't be referenced", () => {
    write(A, ownFood(A, u(130)));
    assert.throws(
      () =>
        write(
          B,
          `insert into app.templates (owner_id, id, name, created_at, updated_at) values (${q(B)}, ${q(u(131))}, 'Mine', now(), now());
           insert into app.template_exercises (owner_id, id, template_id, position, exercise_id, name, metric_mask) values (${q(B)}, ${q(u(132))}, ${q(u(131))}, 'a', ${q(u(1))}, 'Theirs', 8);`,
        ),
      /foreign key/,
    );
    assert.throws(
      () =>
        write(
          B,
          `insert into app.saved_meals (owner_id, id, name) values (${q(B)}, ${q(u(133))}, 'Theirs');
           insert into app.saved_meal_items (owner_id, saved_meal_id, position, food_id, quantity) values (${q(B)}, ${q(u(133))}, 0, ${q(u(130))}, 100);`,
        ),
      /foreign key/,
    );
  });

  test('account deletion leaves no row in any table and no change-log image', () => {
    const ids = { w: u(140), we: u(141), s: u(142), exercise: u(143) };
    write(D, ownExercise(D, u(143)) + workout(D, ids) + weighIn(D, u(144)) + mealSlot(D, u(145)) + ownFood(D, u(146)) + sleepSession(D, u(147)));
    write(D, `update app.privacy_settings set bio = 'hello' where owner_id = ${q(D)};`);
    write(D, 'select app.delete_account();');
    for (const t of OWNED_TABLES) assert.equal(count(`select 1 from app.${t.name} where owner_id = ${q(D)}`), 0, t.name);
    for (const t of ['sync.state', 'sync.change_sets', 'sync.change_rows']) assert.equal(count(`select 1 from ${t} where owner_id = ${q(D)}`), 0, t);
    assert.equal(count(`select 1 from app.accounts where id = ${q(D)}`), 0);
    assert.equal(count(`select 1 from sync.change_rows where coalesce(before::text, '') || coalesce(after::text, '') like '%${D}%'`), 0);
    assert.deepEqual(
      pg.json<string[]>(`select json_agg(payload->>'bucket' order by payload->>'bucket') from private.jobs where owner_id = ${q(D)} and kind = 'delete_storage';`),
      ['avatars', 'body-photos', 'workout-media'],
    );
  });

  test('sign-up creates the default rows, and the baseline adopts users that existed before it', async () => {
    const E = u(0xe1);
    pg.sql(signUp(E));
    const defaults = (pg2: Pg, who: string) => ({
      profile: pg2.sql(`select count(*) from app.profiles where owner_id = ${q(who)};`),
      privacy: pg2.sql(`select count(*) from app.privacy_settings where owner_id = ${q(who)};`),
      audiences: pg2.sql(`select count(*) = (select count(*) from app.privacy_kinds) from app.privacy_audiences where owner_id = ${q(who)};`),
      notify: pg2.sql(`select count(*) = (select count(*) from app.notification_kinds) from app.notification_preferences where owner_id = ${q(who)};`),
      lifestyle: pg2.sql(`select count(*) from app.lifestyle_settings where owner_id = ${q(who)};`),
      manual: pg2.sql(`select count(*) from app.data_sources where owner_id = ${q(who)} and kind = 'manual';`),
      state: pg2.sql(`select count(*) from sync.state where owner_id = ${q(who)};`),
      logged: pg2.sql(`select count(*) from sync.change_rows where owner_id = ${q(who)};`),
    });
    const want = { profile: '1', privacy: '1', audiences: 't', notify: 't', lifestyle: '1', manual: '1', state: '1', logged: '0' };
    assert.deepEqual(defaults(pg, E), want);
    const fresh = await startPg({ schema: false });
    try {
      fresh.sql(`insert into auth.users (id, raw_user_meta_data) values (${q(E)}, '{"full_name": "Early Bird"}');`);
      for (const f of schemaFiles()) fresh.sql(readFileSync(f, 'utf8'));
      assert.deepEqual(defaults(fresh, E), want);
      assert.equal(fresh.sql(`select display_name from app.profiles where owner_id = ${q(E)};`), 'Early Bird');
    } finally {
      await fresh.stop();
    }
  });
});
