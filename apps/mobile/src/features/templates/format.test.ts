import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveUnits, type TemplateChange } from '@swole/shared';
import { changeLine, exerciseNames, planSummary } from './format';

const metric = resolveUnits({ system: 'metric' } as never);

test('change lines read as sentences in the user units', () => {
  const lines = (cs: TemplateChange[]) => cs.map((c) => changeLine(c, metric));
  assert.deepEqual(
    lines([
      { kind: 'added', exercise: 'Dips', sets: 3 },
      { kind: 'removed', exercise: 'Curl' },
      { kind: 'swapped', from: 'Bench Press', to: 'Incline Bench' },
      { kind: 'sets', exercise: 'Squat', from: 3, to: 4 },
      { kind: 'order' },
    ]),
    ['Added Dips (3 sets)', 'Removed Curl', 'Swapped Bench Press for Incline Bench', 'Squat: 3 → 4 sets', 'Changed the exercise order'],
  );
  assert.match(changeLine({ kind: 'values', exercise: 'Squat', metric: 'load', from: [100, 100], to: [105, 105], display: {} }, metric), /^Squat: weight 100 ?kg → 105 ?kg on 2 sets$/);
  assert.equal(changeLine({ kind: 'values', exercise: 'Squat', metric: 'reps', from: [5, 5], to: [6, 8], display: {} }, metric), 'Squat: reps up on 2 sets');
  assert.equal(changeLine({ kind: 'rest', exercise: 'Squat', from: [90], to: [120] }, metric), 'Squat: rest 1:30 → 2:00');
});

test('summaries', () => {
  assert.equal(planSummary([]), 'No exercises yet');
  assert.equal(planSummary([{ sets: [1, 2, 3] as never }]), '1 exercise · 3 sets');
  assert.equal(exerciseNames([{ name: 'A' }, { name: 'B' }]), 'A and B');
  assert.equal(exerciseNames([{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }, { name: 'E' }]), 'A, B, C and 2 more');
});
