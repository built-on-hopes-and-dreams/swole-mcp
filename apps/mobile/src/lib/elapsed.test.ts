import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatLength } from './elapsed';

test('formatLength reads as a length, never as a clock time', () => {
  const s = 1000;
  assert.equal(formatLength(0), '0 s');
  assert.equal(formatLength(45 * s), '45 s');
  assert.equal(formatLength(91 * s), '1 min');
  assert.equal(formatLength(18 * 60 * s + 28 * s), '18 min');
  assert.equal(formatLength(3600 * s), '1 h');
  assert.equal(formatLength(91 * 60 * s), '1 h 31 min');
  assert.equal(formatLength(18 * 3600 * s + 28 * 60 * s + 15 * s), '18 h 28 min');
  assert.equal(formatLength(-5 * s), '0 s');
});

test('nextTick lands on the next turn of the clock it serves', async () => {
  const { nextTick } = await import('./elapsed');
  // A session that started at 10 400 ms turns over at 11 400, 12 400, …
  assert.equal(nextTick(10_400, 1000, 10_400), 11_400);
  assert.equal(nextTick(11_399, 1000, 10_400), 11_400);
  assert.equal(nextTick(11_400, 1000, 10_400), 12_400);
  // A countdown ending at 95 250 shows its next second at 94 250 while running.
  assert.equal(nextTick(93_900, 1000, 95_250), 94_250);
  // Minute labels on the wall-clock grid.
  assert.equal(nextTick(125_000, 60_000, 0), 180_000);
});
