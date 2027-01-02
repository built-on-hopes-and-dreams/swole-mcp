import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNTED_BY_DEFAULT } from './set-types.ts';
import { e1rmKg, progressKind, summarizeExercise, summaryInputKey, SPARK_POINTS } from './exercise-stats.ts';
import type { Workout } from './workout.ts';

const set = (values: Record<string, number>, done = true, type = 'main') => ({
  id: crypto.randomUUID(), type, values, doneAt: done ? '2026-12-01T10:10:00.000Z' : null,
}) as Workout['exercises'][number]['sets'][number];

function workout(day: number, exerciseId: string, metrics: string[], sets: ReturnType<typeof set>[], bodyMassKg: number | null = null): Workout {
  const at = `2026-11-${String(day).padStart(2, '0')}T10:00:00.000Z`;
  return {
    id: crypto.randomUUID(), name: 'W', templateId: null, templateVersion: null, bodyMassWeighInId: null, scheduled: null, records: [], startedAt: at, endedAt: at, note: '', bodyMassKg, audience: 'default', companions: [], updatedAt: at,
    exercises: [{ id: crypto.randomUUID(), exerciseId, name: exerciseId, metrics, setTypes: ['main'], display: {}, note: '', sets } as unknown as Workout['exercises'][number]],
  };
}

test('progress kind follows the columns', () => {
  assert.equal(progressKind({ metrics: ['load', 'reps'], bodyFraction: 0 }), 'e1rm');
  assert.equal(progressKind({ metrics: ['reps'], bodyFraction: 0.6 }), 'e1rm');
  assert.equal(progressKind({ metrics: ['reps'], bodyFraction: 0 }), 'reps');
  assert.equal(progressKind({ metrics: ['distance', 'duration'], bodyFraction: 0 }), 'distance');
  assert.equal(progressKind({ metrics: ['duration'], bodyFraction: 0 }), 'duration');
  assert.equal(e1rmKg(100, 1), 100);
  assert.equal(e1rmKg(100, 30), e1rmKg(100, 12));
});

test('summary counts done main sets, volume and the best session', () => {
  const facts = { metrics: ['load', 'reps'] as const, bodyFraction: 0 };
  const ws = [
    workout(2, 'cat-bench', ['load', 'reps'], [set({ load: 100, reps: 5 }), set({ load: 60, reps: 10 }, true, 'warmup'), set({ load: 200, reps: 1 }, false)]),
    workout(1, 'cat-bench', ['load', 'reps'], [set({ load: 80, reps: 5 }), set({ load: 80, reps: 5 })]),
    workout(3, 'cat-squat', ['load', 'reps'], [set({ load: 140, reps: 5 })]),
  ];
  const s = summarizeExercise('cat-bench', ws, { ...facts, metrics: [...facts.metrics] }, null, COUNTED_BY_DEFAULT);
  assert.deepEqual([s.sessions, s.sets, s.reps, s.volumeKg], [2, 3, 15, 1300]);
  assert.equal(s.firstAt, ws[1]!.startedAt);
  assert.equal(s.lastAt, ws[0]!.startedAt);
  assert.deepEqual(s.progress.points.map((p) => Math.round(p.value)), [93, 117]);
  assert.equal(s.progress.bestAt, ws[0]!.startedAt);
});

test('bodyweight volume uses the weigh-in of the day, else the fallback; key tracks what matters', () => {
  const facts = { metrics: ['added_load', 'reps'] as ('added_load' | 'reps')[], bodyFraction: 1 };
  const ws = [workout(1, 'x', ['added_load', 'reps'], [set({ added_load: 0, reps: 10 })], 70), workout(2, 'x', ['added_load', 'reps'], [set({ added_load: 0, reps: 10 })])];
  assert.equal(summarizeExercise('x', ws, facts, 80, COUNTED_BY_DEFAULT).volumeKg, 1500);
  assert.notEqual(summaryInputKey(facts, 80, COUNTED_BY_DEFAULT), summaryInputKey(facts, 81, COUNTED_BY_DEFAULT));
  assert.equal(summaryInputKey({ metrics: ['load', 'reps'], bodyFraction: 0 }, 80, COUNTED_BY_DEFAULT), summaryInputKey({ metrics: ['load', 'reps'], bodyFraction: 0 }, 81, COUNTED_BY_DEFAULT));
  assert.equal(summaryInputKey(undefined, 80, COUNTED_BY_DEFAULT), 'v4|main,left,right,drop,failure|none');
});

test('sparkline keeps the latest sessions only', () => {
  const ws = Array.from({ length: SPARK_POINTS + 4 }, (_, i) => workout(i + 1, 'r', ['reps'], [set({ reps: i + 1 })]));
  const s = summarizeExercise('r', ws, { metrics: ['reps'], bodyFraction: 0 }, null, COUNTED_BY_DEFAULT);
  assert.equal(s.progress.points.length, SPARK_POINTS);
  assert.equal(s.progress.points.at(-1)!.value, SPARK_POINTS + 4);
});

test('progress on any column: the lowest pace and the highest level are the bests', () => {
  assert.equal(progressKind({ metrics: ['level', 'calories'], bodyFraction: 0 }), 'level');
  assert.equal(progressKind({ metrics: ['pace'], bodyFraction: 0 }), 'pace');
  const pace = [
    workout(1, 'run', ['pace'], [set({ pace: 0.36 }), set({ pace: 0.33 })]),
    workout(2, 'run', ['pace'], [set({ pace: 0.34 })]),
  ];
  const s = summarizeExercise('run', pace, { metrics: ['pace'], bodyFraction: 0 }, null, COUNTED_BY_DEFAULT);
  assert.deepEqual(s.progress.points.map((p) => p.value), [0.33, 0.34]);
  assert.equal(s.progress.best, 0.33);
  assert.equal(s.progress.bestAt, pace[0]!.startedAt);
  // Sets logged before a column existed simply have no value for it.
  const level = summarizeExercise('run', pace, { metrics: ['level'], bodyFraction: 0 }, null, COUNTED_BY_DEFAULT);
  assert.deepEqual([level.sessions, level.progress.best, level.progress.points], [2, null, []]);
});
