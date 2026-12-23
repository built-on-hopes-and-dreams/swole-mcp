/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clockLabel } from './clockText';

test('a stored time reads as the phone shows time', () => {
  assert.deepEqual(['00:05', '07:30', '12:00', '22:30'].map((x) => clockLabel(x, false)), ['12:05 AM', '7:30 AM', '12:00 PM', '10:30 PM']);
  assert.equal(clockLabel('07:30', true), '07:30');
});
