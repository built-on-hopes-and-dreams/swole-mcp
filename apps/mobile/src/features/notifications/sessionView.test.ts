import { COUNTED_BY_DEFAULT } from '@swole/shared';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Workout, WorkoutExercise } from '@swole/shared';
import { sameView, sessionView } from './sessionView';

const ex = (name: string, done: number, total: number): WorkoutExercise => ({
  id: randomUUID(),
  exerciseId: `cat-${name}`,
  name,
  metrics: ['load', 'reps'],
  setTypes: ['main', 'warmup'],
  display: {},
  note: '',
  templateExerciseId: null, supersetId: null, progression: null,
  sets: Array.from({ length: total }, (_, i) => ({ id: randomUUID(), type: 'main' as const, values: {}, restSec: 90, note: '', templateSetId: null, turn: null, doneAt: i < done ? '2026-12-14T10:00:00.000Z' : null })),
});
const workout = (exercises: WorkoutExercise[], name = 'Push'): Workout => ({
  id: randomUUID(),
  name,
  templateId: null,
  templateVersion: null,
  bodyMassWeighInId: null,
  scheduled: null,
  startedAt: '2026-12-14T09:30:00.000Z',
  endedAt: null,
  note: '',
  bodyMassKg: null,
  records: [],
  audience: 'default',
  companions: [],
  updatedAt: '2026-12-14T10:00:00.000Z',
  exercises,
});

test('elapsed: sets done of the sets that count, warm-ups left out', () => {
  const bench = ex('Bench', 2, 3);
  bench.sets[0]!.type = 'warmup';
  const v = sessionView(workout([bench, ex('Fly', 0, 2)]), null, COUNTED_BY_DEFAULT);
  assert.equal(v.title, 'Push');
  assert.equal(v.text, '1 of 4 sets done');
  assert.equal(v.startedAtMs, Date.parse('2026-12-14T09:30:00.000Z'));
  assert.equal(v.restEndsAtMs, 0);
  assert.equal(sessionView(workout([], ' '), null, COUNTED_BY_DEFAULT).title, 'Workout');
  assert.equal(sessionView(workout([], ' '), null, COUNTED_BY_DEFAULT).text, 'Workout in progress');
});

test('resting after a set names the next one, across exercises', () => {
  const bench = ex('Bench', 3, 3);
  const fly = ex('Fly', 0, 2);
  const w = workout([bench, fly]);
  const run = { workoutId: w.id, mode: 'countdown' as const, endsAt: 5000, total: 90, rest: { exerciseId: bench.id, setId: bench.sets[2]!.id } };
  const v = sessionView(w, run, COUNTED_BY_DEFAULT);
  assert.equal(v.restEndsAtMs, 5000);
  assert.equal(v.restTotalMs, 90_000);
  assert.equal(v.restText, 'Resting after Bench');
  assert.equal(v.restDoneText, 'Next: Fly, set 1 of 2');
});

test('the next set wraps to one skipped earlier; all done says so', () => {
  const bench = ex('Bench', 1, 3);
  bench.sets[2]!.doneAt = '2026-12-14T10:05:00.000Z'; // set 2 skipped, set 3 done
  const w = workout([bench]);
  const run = { workoutId: w.id, mode: 'countdown' as const, endsAt: 5000, total: 60, rest: { exerciseId: bench.id, setId: bench.sets[2]!.id } };
  assert.equal(sessionView(w, run, COUNTED_BY_DEFAULT).restDoneText, 'Next: Bench, set 2 of 3');
  const all = workout([ex('Bench', 3, 3)]);
  const last = all.exercises[0]!;
  assert.equal(sessionView(all, { ...run, workoutId: all.id, rest: { exerciseId: last.id, setId: last.sets[2]!.id } }, COUNTED_BY_DEFAULT).restDoneText, 'All sets done. Finish when you are ready.');
});

test('a plain countdown, and a timer from another workout', () => {
  const w = workout([ex('Bench', 0, 1)]);
  const v = sessionView(w, { workoutId: w.id, mode: 'countdown', endsAt: 5000, total: 30 }, COUNTED_BY_DEFAULT);
  assert.equal(v.restText, 'Timer running');
  assert.equal(v.restDoneText, 'Your timer is done.');
  assert.equal(sessionView(w, { workoutId: 'other', mode: 'countdown', endsAt: 5000, total: 30 }, COUNTED_BY_DEFAULT).restEndsAtMs, 0);
  assert.equal(sessionView(w, { workoutId: w.id, mode: 'stopwatch', since: 0 }, COUNTED_BY_DEFAULT).restEndsAtMs, 0);
  assert.ok(sameView(sessionView(w, null, COUNTED_BY_DEFAULT), sessionView(w, null, COUNTED_BY_DEFAULT)));
});
