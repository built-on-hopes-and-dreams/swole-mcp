/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatRest, formatRestClock } from './format';

test('a rest reads as minutes and seconds, an hour as 60:00', () => {
  assert.equal(formatRest(null), 'Off');
  assert.equal(formatRest(0), 'Off');
  assert.equal(formatRest(90), '1:30');
  assert.equal(formatRest(900), '15:00');
  assert.equal(formatRest(3600), '60:00');
});

test('an hour-long rest counts down without switching to hours', () => {
  assert.equal(formatRestClock(3600), '60:00');
  assert.equal(formatRestClock(3599.7), '60:00');
  assert.equal(formatRestClock(3599.4), '59:59');
  assert.equal(formatRestClock(0.2), '0:00');
  assert.equal(formatRestClock(-3), '0:00');
});
