// The data layer's pure parts: ids, fractional positions, the SQL builder, aggregate round-trips.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AGGREGATES, diffRows, isoAtOffset, offsetOf, type RowOp } from './aggregates.ts';
import { commandUuid, uuidv5 } from './ids.ts';
import { assignPositions, freshKeys, keyBetween } from './positions.ts';
import { buildDelete, buildInsert, buildSelect, buildUpdate, matches } from './sql.ts';
import { olderThan, writeOrder } from './tx.ts';
import { workoutSchema, type Workout } from '../workout.ts';

test('uuidv5 matches RFC 4122 (the DNS example) and a command makes the same ids on every side', () => {
  assert.equal(uuidv5('6ba7b810-9dad-11d1-80b4-00c04fd430c8', 'www.example.com'), '2ed6657d-e927-568b-95e1-2665a8aea6a2');
  const c = randomUUID();
  assert.equal(commandUuid(c, 1), commandUuid(c, 1));
  assert.notEqual(commandUuid(c, 1), commandUuid(c, 2));
});

test('fractional positions: always room between, a saved list keeps what did not move', () => {
  const keys = freshKeys(50);
  assert.deepEqual([...keys].sort(), keys);
  assert.ok(keys.every((k) => /^[0-9A-Za-z]+$/.test(k) && !k.endsWith('0')));
  let a = keyBetween(null, null);
  let b = keyBetween(a, null);
  for (let i = 0; i < 200; i++) {
    const m = keyBetween(a, b);
    assert.ok(a < m && m < b, `${a} < ${m} < ${b}`);
    if (i % 2) a = m;
    else b = m;
  }
  const prev = new Map([
    ['x', 'A'],
    ['y', 'M'],
    ['z', 'a'],
  ]);
  const moved = assignPositions(['y', 'x', 'z'], prev);
  assert.equal(moved[0], 'M');
  assert.equal(moved[2], 'a');
  assert.ok(moved[0]! < moved[1]! && moved[1]! < moved[2]!);
  const inserted = assignPositions(['x', 'new', 'y', 'z'], prev);
  assert.deepEqual([inserted[0], inserted[2], inserted[3]], ['A', 'M', 'a']);
});

test('the SQL builder writes Postgres and SQLite from one Where', () => {
  const pg = buildSelect('pg', 'workouts', { owner_id: 'o', started_at: { gte: '2026-01-01T00:00:00Z', lt: '2026-02-01T00:00:00Z' }, ended_at: { ne: null }, id: { in: ['a', 'b'] } }, { order: [['started_at', 'desc']], limit: 5 });
  assert.equal(
    pg.text,
    'select to_jsonb(t) as r from app."workouts" t where t."owner_id" = $1 and t."started_at" >= $2 and t."started_at" < $3 and t."ended_at" is not null and t."id" in ($4, $5) order by t."started_at" desc limit 5',
  );
  assert.deepEqual(pg.params, ['o', '2026-01-01T00:00:00Z', '2026-02-01T00:00:00Z', 'a', 'b']);
  assert.match(buildSelect('sqlite', 'workouts', { owner_id: 'o' }).text, /from "workouts" t where t."owner_id" = \?/);
  assert.match(buildInsert('pg', 'body_measurements', { owner_id: 'o', id: 'i' }).text, /insert into app."body_measurements" as t \("owner_id", "id"\) values \(\$1, \$2\) returning to_jsonb\(t\)/);
  assert.match(buildUpdate('pg', 'body_measurements', { owner_id: 'o', id: 'i' }, { note: 'x' }).text, /set "note" = \$1 where t."owner_id" = \$2 and t."id" = \$3/);
  assert.match(buildDelete('sqlite', 'body_measurements', { owner_id: 'o', id: 'i' }).text, /^delete from "body_measurements" where "body_measurements"."owner_id" = \? and "body_measurements"."id" = \? returning/);
  assert.throws(() => buildSelect('pg', 'workouts', { nope: 1 }), /unknown column/);
  // The same Where in TypeScript: timestamps compare as instants.
  assert.ok(matches('workouts', { started_at: '2026-01-10T10:00:00+05:30', ended_at: null }, { started_at: { gte: '2026-01-10T04:30:00Z' }, ended_at: null }));
  assert.ok(!matches('workouts', { started_at: '2026-01-10T10:00:00+05:30' }, { started_at: { gt: '2026-01-10T04:30:00Z' } }));
});

test('the SQLite dialect binds what the mirror stores: timestamptz values as their canonical instant, booleans as 0/1', () => {
  const q = buildSelect('sqlite', 'body_measurements', { owner_id: 'o', at: { gt: '2026-01-10T10:00:00+05:30', lte: '2026-01-10T09:00:00.5-08:00' }, id: { in: ['a'] } });
  assert.deepEqual(q.params, ['o', '2026-01-10T04:30:00.000Z', '2026-01-10T17:00:00.500Z', 'a']);
  assert.deepEqual(buildSelect('sqlite', 'workouts', { started_at: '2026-01-10T10:00:00+05:30' }).params, ['2026-01-10T04:30:00.000Z']);
  assert.deepEqual(buildSelect('sqlite', 'sleep_sessions', { is_main: true }).params, [1]);
  assert.deepEqual(buildInsert('sqlite', 'body_measurements', { at: '2026-01-10T10:00:00+05:30' }).params, ['2026-01-10T04:30:00.000Z']);
  assert.deepEqual(buildUpdate('sqlite', 'workouts', { owner_id: 'o', id: 'i' }, { ended_at: '2026-01-10T10:00:00-01:00' }).params, ['2026-01-10T11:00:00.000Z', 'o', 'i']);
  assert.throws(() => buildSelect('sqlite', 'body_measurements', { at: { lte: 'yesterday' } }), /Invalid time value/);
  // Postgres takes the value as it is and compares instants itself.
  assert.deepEqual(buildSelect('pg', 'body_measurements', { at: { lte: '2026-01-10T10:00:00+05:30' } }).params, ['2026-01-10T10:00:00+05:30']);
});

test('times keep their offset; a workout round-trips through its rows and an unchanged one diffs to nothing', () => {
  assert.equal(offsetOf('2026-12-19T10:00:00+05:30'), 330);
  assert.equal(offsetOf('2026-12-19T10:00:00-03:00'), -180);
  assert.equal(offsetOf('2026-12-19T10:00:00Z'), 0);
  assert.equal(isoAtOffset('2026-12-19T04:30:00.000Z', 330), '2026-12-19T10:00:00.000+05:30');
  const at = '2026-12-19T10:00:00.000+05:30';
  const w: Workout = workoutSchema.parse({
    id: randomUUID(),
    name: 'Push',
    templateId: null,
    startedAt: at,
    endedAt: '2026-12-19T11:00:00.000+05:30',
    updatedAt: at,
    exercises: [
      {
        id: randomUUID(),
        exerciseId: 'cat-bench-press',
        name: 'Bench press',
        metrics: ['load', 'reps'],
        setTypes: ['warmup', 'main'],
        display: { load: 'lb' },
        sets: [
          { id: randomUUID(), type: 'main', values: { load: 100, reps: 5 }, doneAt: '2026-12-19T10:10:00.000+05:30' },
          { id: randomUUID(), type: 'warmup', values: { load: 60 }, restSec: 90, doneAt: '2026-12-19T10:05:00.000+05:30' },
        ],
      },
    ],
    records: [],
    companions: [],
  });
  const a = AGGREGATES.workout;
  const rows = a.toRows('o', w, {});
  assert.deepEqual(a.fromRows(rows), w);
  assert.deepEqual(diffRows(rows, a.toRows('o', w, rows)), []);
  const moved = { ...w, exercises: [{ ...w.exercises[0]!, sets: [...w.exercises[0]!.sets].reverse() }] };
  const ops = diffRows(rows, a.toRows('o', moved, rows));
  assert.deepEqual(
    ops.map((o) => [o.op, o.table]),
    [['update', 'workout_sets']],
    'moving a set rewrites only that set',
  );
});

test('a change-log page cursor compares instants, then ids', () => {
  const before = { at: '2026-01-10T10:00:00+05:30', id: 'm' };
  assert.ok(olderThan({ committedAt: '2026-01-10T04:29:59.999Z', id: 'z' }, before));
  assert.ok(olderThan({ committedAt: '2026-01-10T04:30:00.000Z', id: 'a' }, before), 'the same instant, a lower id');
  assert.ok(!olderThan({ committedAt: '2026-01-10T04:30:00.000Z', id: 'z' }, before));
  assert.ok(!olderThan({ committedAt: '2026-01-10T05:00:00.000Z', id: 'a' }, before), 'later, though "05:00Z" < "10:00+05:30" as text');
  assert.ok(olderThan({ committedAt: '2026-01-10T05:00:00.000Z', id: 'a' }, null));
});

test('a set type goes with its exercise, or last when the exercise stays; 20,000 of them are put in order at once', () => {
  const exercise = (id: string): RowOp => ({ op: 'delete', table: 'workout_exercises', key: { id } });
  const type = (workout_exercise_id: string): RowOp => ({ op: 'delete', table: 'workout_exercise_set_types', key: { workout_exercise_id, set_type: 'main' } });
  const moved: RowOp = { op: 'update', table: 'workout_sets', key: { id: 's' }, patch: { set_type: 'drop' } };
  assert.deepEqual(writeOrder([type('stays'), moved, exercise('goes'), type('goes')]), [type('goes'), exercise('goes'), moved, type('stays')]);

  const ids = Array.from({ length: 20_000 }, (_, i) => `e${i}`);
  const began = performance.now();
  assert.equal(writeOrder([...ids.map(exercise), ...ids.map(type)]).length, 40_000);
  assert.ok(performance.now() - began < 2000, 'the server answers no one else while it sorts');
});
