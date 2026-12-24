import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evenWork, mostUneven, sideText } from './sides.ts';
import { COUNTED_BY_DEFAULT, countedSetTypes, setCount, type SetTypeId } from '../set-types.ts';

test('a side is named only when it did more', () => {
  assert.equal(sideText(evenWork(500)), null);
  assert.equal(sideText({ left: 100, right: 103 }), null);
  assert.equal(sideText({ left: 120, right: 100 }), 'Left +20%');
  assert.equal(sideText({ left: 100, right: 250 }), 'Right ×2.5');
  assert.equal(sideText({ left: 100, right: 0 }), 'Left only');
  assert.equal(sideText({ left: 0, right: 0 }), null);
});

test('what counts is the user\'s choice, but working and one-side sets always do', () => {
  assert.deepEqual([...COUNTED_BY_DEFAULT], ['main', 'left', 'right', 'drop', 'failure']);
  assert.deepEqual([...countedSetTypes({ warmup: true, drop: false, main: false })], ['warmup', 'main', 'left', 'right', 'failure']);
});

test('a left and a right set are one set', () => {
  const n = (...t: SetTypeId[]) => setCount(t.map((type) => ({ type })));
  assert.equal(n('left', 'right', 'left', 'right'), 2);
  assert.equal(n('left', 'left', 'right', 'main'), 3);
});

test('the most uneven muscle is the one with the most work between its sides; close to even is not told', () => {
  assert.equal(mostUneven([['lats', { left: 105, right: 100 }]]), null);
  assert.deepEqual(mostUneven([['traps', { left: 4, right: 0 }], ['lats', { left: 100, right: 130 }], ['chest', { left: 9, right: 9 }]]), { muscle: 'lats', sides: { left: 100, right: 130 }, others: 1 });
});
