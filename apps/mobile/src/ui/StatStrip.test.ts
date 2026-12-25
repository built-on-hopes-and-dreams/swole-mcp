import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitRow, type CellNeed } from './fitRow';

const cells = (...c: [label: number, value: number][]): CellNeed[] => c.map(([label, value]) => ({ label, value }));
const total = (needs: readonly number[], gap: number) => needs.reduce((a, n) => a + n, gap * (needs.length - 1));

test('a row of stats keeps one size, and every label whole', () => {
  const easy = fitRow(cells([55, 20], [26, 30], [45, 100], [52, 80]), 347, 16);
  assert.deepEqual([easy.columns, easy.scale], [4, 1], 'room for all: full size, the long one simply takes more');
  const tight = fitRow(cells([55, 20], [26, 30], [45, 110], [52, 120]), 330, 16);
  assert.equal(tight.columns, 4);
  assert.ok(tight.scale < 1 && tight.scale >= 0.74, 'every value by the same factor');
  assert.ok(tight.needs[0]! >= 55 && tight.needs[3]! >= 52, 'a short value does not cut its label');
  assert.ok(total(tight.needs, 16) <= 330);
});

test('a row too narrow for its values at a readable size goes two to a row', () => {
  const two = fitRow(cells([80, 40], [60, 60], [80, 150], [80, 140]), 320, 16);
  assert.deepEqual([two.columns, two.scale], [2, 1]);
  assert.equal(two.needs.length, 4);
  assert.deepEqual(fitRow([], 320, 16).needs, []);
});
