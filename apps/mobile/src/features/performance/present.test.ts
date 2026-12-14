import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveUnits } from '@swole/shared';
import { ordinal, perfValueText, rankWords } from './present';

test('perf values read in the lifter units', () => {
  const metric = resolveUnits(null);
  assert.equal(perfValueText('reps_at_weight', 8, metric), '8 reps');
  assert.equal(perfValueText('reps', 1, metric), '1 rep');
  assert.equal(perfValueText('session_volume', 12450, metric), '12,450 kg');
  assert.match(perfValueText('heaviest', 102.5, metric), /102\.5\s?kg/);
});

test('ranks read as words', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st']);
  assert.equal(rankWords({ rank: 1, tie: false, of: 0 }), 'First time');
  assert.equal(rankWords({ rank: 1, tie: true, of: 3 }), 'Ties your best');
  assert.equal(rankWords({ rank: 5, tie: false, of: 9 }), '5th best');
});
