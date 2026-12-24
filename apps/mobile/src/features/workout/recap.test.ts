import { COUNTED_BY_DEFAULT } from '@swole/shared';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { StatContext, Workout } from '@swole/shared';
import { changeFrom, changeText, exerciseLines } from './recap';

const ctx: StatContext = { facts: () => ({ muscles: [], bodyFraction: 0 }), counted: COUNTED_BY_DEFAULT, bodyMassKg: null };
const set = (id: string, load: number, reps: number, type = 'main') => ({ id, type, values: { load, reps }, restSec: null, note: '', doneAt: '2026-12-01T10:00:00.000Z' });
const ex = (id: string, sets: ReturnType<typeof set>[]) => ({ id, exerciseId: `cat-${id}`, name: id, metrics: ['load', 'reps'], setTypes: ['main'], display: {}, note: '', sets });

test('change: share of the earlier number, nothing to compare against zero', () => {
  assert.equal(changeFrom(110, 100), 0.1);
  assert.equal(changeFrom(5, 0), null);
  assert.equal(changeText(0.123), '+12%');
  assert.equal(changeText(-0.04), '-4%');
  assert.equal(changeText(0.001), 'Same');
});

test('exercise lines: sets, counting volume, effort against the busiest, best medal', () => {
  const w = {
    exercises: [ex('bench', [set('a', 100, 5, 'warmup'), set('b', 100, 5), set('c', 100, 5)]), ex('row', [set('d', 50, 10)])],
    records: [
      { exerciseInstanceId: 'bench', exerciseId: 'cat-bench', setId: 'b', rank: 2, kind: 'e1rm', value: 1 },
      { exerciseInstanceId: 'bench', exerciseId: 'cat-bench', setId: 'c', rank: 1, kind: 'e1rm', value: 1 },
    ],
  } as unknown as Workout;
  const [bench, row] = exerciseLines(w, ctx);
  assert.deepEqual([bench!.sets, bench!.volumeKg, bench!.weight, bench!.medal], [3, 1000, 1, 1]);
  assert.deepEqual([row!.sets, row!.volumeKg, row!.medal], [1, 500, null]);
  assert.equal(row!.weight, 1 / 3);
});
