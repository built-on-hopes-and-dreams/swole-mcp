import assert from 'node:assert/strict';
import { test } from 'node:test';
import { settled } from './settled';

test('a sheet follows its content, and not the rounding of its own place', () => {
  // As the test phone measured them: one pixel off and back, with every move of the sheet.
  const measured = [681.90478515625, 681.142822265625, 681.90478515625, 681.142822265625];
  let height: number | null = null;
  const taken = new Set(measured.map((now) => (height = settled(height, now))));
  assert.equal(taken.size, 1);
  // A line more is a new height, and so is one less.
  assert.equal(settled(681.9, 703.9), 703.9);
  assert.equal(settled(681.9, 660), 660);
});
