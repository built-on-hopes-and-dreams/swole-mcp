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
