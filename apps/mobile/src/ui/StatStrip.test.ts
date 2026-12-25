import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitRow } from './fitRow';

test('a row of stats keeps one size, and shrinks as a whole only when it cannot hold every value', () => {
  assert.deepEqual(fitRow([20, 30, 110, 80], 400, 12), { scale: 1, needs: [20, 30, 110, 80] }, 'room for all: full size, the long one simply takes more');
  const tight = fitRow([20, 30, 160, 126], 204, 12);
  assert.equal(tight.scale, 0.5, 'every value by the same factor');
  assert.equal(tight.needs.reduce((a, n) => a + n, 0) + 12 * 3, 204, 'and the row is exactly full');
});
