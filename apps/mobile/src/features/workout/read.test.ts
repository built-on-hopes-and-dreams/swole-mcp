// Reads of workouts that history screens gate on: the finished revision kept in memory (moves with
// finished workouts, never with the running one), and an exercise's history found newest first in SQL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exerciseSchema } from '@swole/shared';
import { catalogOf, testEngine } from '../../../test/node-sqlite';
import { finishedRev, workoutsWith } from './read';

const ME = '00000000-0000-4000-8000-000000000001';
const BENCH = exerciseSchema.parse({ id: 'cat-bench', name: 'Bench', metrics: ['load', 'reps'] });
const ROW = exerciseSchema.parse({ id: 'cat-row', name: 'Row', metrics: ['load', 'reps'] });

const setup = () => testEngine(ME, { catalog: [catalogOf([BENCH, ROW])] });
const log = (engine: ReturnType<typeof setup>['engine'], day: number, exerciseId: string) =>
  engine.run<{ workout: { id: string } }>('log_workout', {
    name: `Day ${day}`,
    startedAt: `2026-12-${String(day).padStart(2, '0')}T10:00:00.000Z`,
    endedAt: `2026-12-${String(day).padStart(2, '0')}T11:00:00.000Z`,
    exercises: [{ exerciseId, sets: [{ values: { load: 50, reps: 5 } }] }],
  });

test('the finished revision moves with finished workouts and stays still while the running one ticks', async () => {
  const { engine } = setup();
  const r0 = finishedRev(engine);
  await log(engine, 1, 'cat-bench');
  const r1 = finishedRev(engine);
  assert.ok(r1 > r0);
  const { workoutId } = (await engine.run<{ workoutId: string }>('start_workout', { name: 'Now' })).output;
  await engine.run('add_workout_exercise', { workoutId, exerciseId: 'cat-row' });
  assert.equal(finishedRev(engine), r1, 'the running workout moved nothing');
  assert.equal(finishedRev(engine), engine.sql.getFirstSync<{ n: number }>('SELECT n FROM finished_rev')!.n, 'it is the stored revision');
});

test("an exercise's history is the newest finished workouts holding it, up to the limit, newest first", async () => {
  const { engine } = setup();
  for (const day of [3, 1, 5, 2, 4]) await log(engine, day, 'cat-bench');
  await log(engine, 6, 'cat-row');
  await engine.run('start_workout', { name: 'Running' });
  assert.deepEqual(workoutsWith(engine, 'cat-bench', 3).map((w) => w.name), ['Day 5', 'Day 4', 'Day 3']);
  assert.deepEqual(workoutsWith(engine, 'cat-bench').map((w) => w.name), ['Day 5', 'Day 4', 'Day 3', 'Day 2', 'Day 1']);
  assert.deepEqual(workoutsWith(engine, 'cat-row').map((w) => w.name), ['Day 6']);
});
