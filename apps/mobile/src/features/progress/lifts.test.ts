// The Together section's reads: the lifts to pick from (finished, with an e1RM), the phone-local
// choice in order, and each lift's e1RM per session with relative strength only where the workout
// had a body weight.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exerciseSchema, type Exercise } from '@swole/shared';
import { testEngine } from '../../../test/node-sqlite';
import { bundledExerciseRelease } from '../../data/catalog';
import type { Engine } from '../../data/engine';
import { createExerciseLibrary } from '../exercises/library';
import { chosenLifts, liftCandidates, liftsOf, toggleLift } from './lifts';

const ME = '00000000-0000-4000-8000-000000000071';
let clock = Date.parse('2026-12-01T10:00:00.000Z');
const tick = () => new Date((clock += 3_600_000)).toISOString();
const ex = (id: string, over: Partial<Exercise> = {}): Exercise => exerciseSchema.parse({ id, name: id, metrics: ['load', 'reps'], muscles: [{ slug: 'chest', share: 1 }], ...over });

function setup() {
  const { engine } = testEngine(ME, { catalog: [bundledExerciseRelease({ version: 1, exercises: [ex('cat-bench', { name: 'Bench' }), ex('cat-squat', { name: 'Squat' }), ex('cat-plank', { name: 'Plank', metrics: ['duration'] })], retired: [] }, null)] });
  return { engine, library: createExerciseLibrary(engine, { now: tick }) };
}

async function log(engine: Engine, exerciseId: string, values: Record<string, number>, bodyMassKg: number | null) {
  const startedAt = tick();
  const endedAt = tick();
  await engine.run('log_workout', { name: 'W', startedAt, endedAt, bodyMassKg, exercises: [{ exerciseId, sets: [{ values, doneAt: endedAt }] }] });
}

test('lifts to pick: finished exercises with an estimated 1-rep max, by name', async () => {
  const { engine, library } = setup();
  await log(engine, 'cat-squat', { load: 100, reps: 5 }, null);
  await log(engine, 'cat-plank', { duration: 60 }, null);
  await log(engine, 'cat-bench', { load: 60, reps: 5 }, null);
  assert.deepEqual(liftCandidates(engine, library).map((c) => c.id), ['cat-bench', 'cat-squat']);
});

test('the choice stays on this phone, in the order picked; unpicking removes it', () => {
  const { engine } = setup();
  toggleLift(engine, 'cat-squat', true);
  toggleLift(engine, 'cat-bench', true);
  toggleLift(engine, 'cat-squat', true);
  assert.deepEqual(chosenLifts(engine), ['cat-bench', 'cat-squat']);
  toggleLift(engine, 'cat-bench', false);
  assert.deepEqual(chosenLifts(engine), ['cat-squat']);
});

test('each lift’s e1RM per session; relative strength only where the workout had a body weight', async () => {
  const { engine, library } = setup();
  await log(engine, 'cat-bench', { load: 60, reps: 5 }, 80);
  await log(engine, 'cat-bench', { load: 70, reps: 1 }, null);
  const { lifts, sessions } = liftsOf(engine, library, ['cat-bench']);
  assert.equal(lifts[0]!.points.length, 2);
  assert.equal(lifts[0]!.points[0]!.value, 70, '60 kg × 5 is 70 kg e1RM');
  assert.deepEqual(lifts[0]!.relative.map((p) => p.value), [70 / 80]);
  assert.equal(sessions.length, 2);
  assert.match(sessions[0]!.day, /^2026-12-0\d$/);
});
