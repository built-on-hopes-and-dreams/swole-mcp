import assert from 'node:assert/strict';
import { test } from 'node:test';
import { columnsOf, nextPlace, rollTime } from './roll';

test('digits are columns counted from the right, everything else stands still', () => {
  assert.deepEqual(columnsOf('8,330 kg').map((c) => (c.digit === null ? c.char : `${c.key}=${c.digit}`)), ['d4=8', ',', 'd3=3', 'd2=3', 'd1=0', ' ', 'k', 'g']);
  assert.deepEqual(columnsOf('4 h 18 min').filter((c) => c.digit !== null).map((c) => c.order), [0, 1, 2]);
  const keys = columnsOf('4 h 18 min').map((c) => c.key);
  assert.equal(new Set(keys).size, keys.length);
});

test('however fast the days are switched, a column ends on its digit, and rolls at least once round and no more than twice', () => {
  let at = 0;
  for (const d of [3, 7, 7, 0, 9, 1, 2, 2, 5]) {
    const to = nextPlace(at, d);
    assert.equal(to % 10, d);
    assert.ok(to - at >= 10 && to - at < 20, `${at} to ${to}`);
    at = to;
  }
});

test('they land from left to right, all within about half a second', () => {
  const ends = [0, 1, 2, 3, 4, 5, 6, 7].map(rollTime);
  assert.ok(ends.every((e, i) => i === 0 || e >= ends[i - 1]!));
  assert.ok(ends.at(-1)! <= 600);
});
