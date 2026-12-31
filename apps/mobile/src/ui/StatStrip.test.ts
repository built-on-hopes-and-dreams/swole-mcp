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
  assert.equal(fitRow(cells([200, 40], [180, 40]), 300, 16).columns, 1, 'two labels too wide to stand side by side');
  assert.deepEqual(fitRow([], 320, 16).needs, []);
});

test('a grid keeps its columns equal: the widest cell decides for all, and large names take fewer to a row', () => {
  assert.deepEqual([2, 1], [fitRow(cells([60, 90], [50, 40], [60, 20], [40, 30]), 320, 16, 2, true).columns, fitRow(cells([160, 90], [50, 40]), 320, 16, 2, true).columns]);
  const three = fitRow(cells([70, 80], [55, 60], [60, 60]), 320, 16, 3, true);
  assert.deepEqual([three.columns, three.scale], [3, 1]);
  assert.equal(fitRow(cells([110, 80], [55, 60], [60, 60]), 320, 16, 3, true).columns, 2);
});
