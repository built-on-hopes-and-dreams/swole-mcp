import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WORKOUT_STATS, muscleStimulus, stimulusByGroup, workoutSchema, type StatContext, type Workout } from './workout.ts';
import { setLabels, setName, setTypesFor } from './set-types.ts';

const now = '2026-12-13T10:00:00.000Z';
const w: Workout = {
  id: '0b9f2c0e-7a4e-4c1a-9f3e-1f2d3c4b5a69',
  name: 'Push',
  templateId: null,
  templateVersion: null,
  bodyMassWeighInId: null,
  scheduled: null,
  records: [],
  startedAt: now,
  endedAt: null,
  note: '',
  bodyMassKg: null,
  audience: 'default',
  companions: [],
  updatedAt: now,
  exercises: [
    {
      id: '1b9f2c0e-7a4e-4c1a-9f3e-1f2d3c4b5a69',
      exerciseId: 'bench',
      name: 'Bench',
      metrics: ['load', 'reps'],
      setTypes: ['warmup', 'main'],
      display: {},
      note: '',
      templateExerciseId: null,
      sets: [
        { id: '2b9f2c0e-7a4e-4c1a-9f3e-1f2d3c4b5a69', type: 'main', values: { load: 100, reps: 5 }, restSec: null, note: '', doneAt: now, templateSetId: null },
        { id: '3b9f2c0e-7a4e-4c1a-9f3e-1f2d3c4b5a69', type: 'main', values: { load: 100, reps: 5 }, restSec: null, note: '', doneAt: null, templateSetId: null },
      ],
    },
    {
      id: '4b9f2c0e-7a4e-4c1a-9f3e-1f2d3c4b5a69',
      exerciseId: 'pullup',
      name: 'Pull-up',
      metrics: ['added_load', 'reps'],
      setTypes: ['warmup', 'main'],
      display: {},
      note: '',
      templateExerciseId: null,
      sets: [{ id: '5b9f2c0e-7a4e-4c1a-9f3e-1f2d3c4b5a69', type: 'main', values: { added_load: 10, reps: 8 }, restSec: null, note: '', doneAt: now, templateSetId: null }],
    },
  ],
};
const ctx: StatContext = {
  bodyMassKg: 80,
  facts: (id) =>
    id === 'bench'
      ? { bodyFraction: 0, muscles: [{ slug: 'mid-chest', share: 1 }] }
      : { bodyFraction: 1, muscles: [{ slug: 'latissimus-dorsi', share: 1 }] },
};
const stat = (id: string) => WORKOUT_STATS.find((s) => s.id === id)!.compute(w, ctx);

test('workout document validates', () => assert.ok(workoutSchema.safeParse(w).success));

test('stats count only done sets; bodyweight volume includes body mass', () => {
  assert.equal(stat('sets'), 2);
  assert.equal(stat('reps'), 13);
  assert.equal(stat('volume'), 100 * 5 + (80 + 10) * 8);
  assert.equal(stat('exercises'), 2);
});

test('muscle stimulus splits volume by share and size', () => {
  const m = muscleStimulus(w, ctx, (s) => (s === 'latissimus-dorsi' ? 2 : 1));
  assert.equal(m['mid-chest'], 500);
  assert.equal(m['latissimus-dorsi'], 360);
});

test('stimulus rolls up into top-level groups, biggest first', () => {
  const g = stimulusByGroup({ 'mid-chest': 500, 'latissimus-dorsi': 360 });
  assert.equal(g.length, 2);
  assert.equal(g[0]!.value, 500);
  assert.deepEqual(g[0]!.muscles.map((m) => m.slug), ['mid-chest']);
  assert.equal(g[1]!.muscles[0]!.slug, 'latissimus-dorsi');
});

test('warm-up sets stay out of totals', () => {
  const withWarmup: Workout = structuredClone(w);
  withWarmup.exercises[0]!.sets.unshift({ id: '6b9f2c0e-7a4e-4c1a-9f3e-1f2d3c4b5a69', type: 'warmup', values: { load: 40, reps: 10 }, restSec: 60, note: '', doneAt: now, templateSetId: null });
  assert.equal(WORKOUT_STATS.find((s) => s.id === 'sets')!.compute(withWarmup), 2);
});

test('set types come from data plus metrics; labels pair left/right', () => {
  assert.deepEqual(setTypesFor(['warmup', 'main', 'cooldown'], ['load', 'reps']), ['warmup', 'main', 'drop', 'failure', 'cooldown']);
  assert.deepEqual(setTypesFor(['warmup', 'main', 'cooldown'], ['duration']), ['warmup', 'main', 'cooldown']);
  assert.deepEqual(setTypesFor(['main'], ['added_load', 'reps']), ['main', 'drop', 'failure']);
  const types = ['warmup', 'left', 'right', 'left', 'right', 'drop', 'main'] as const;
  assert.deepEqual(setLabels(types.map((type) => ({ type }))), ['W', '1L', '1R', '2L', '2R', 'D', '3']);
});

test('a set is named in words, never by the letter of its column alone', () => {
  const types = ['warmup', 'main', 'left', 'right', 'drop', 'failure', 'cooldown'] as const;
  const labels = setLabels(types.map((type) => ({ type })));
  assert.deepEqual(types.map((type, i) => setName(type, labels[i]!)), ['Warm-up set', 'Set 1', 'Set 2, left side', 'Set 2, right side', 'Drop set', 'Set to failure', 'Cool-down set']);
});
