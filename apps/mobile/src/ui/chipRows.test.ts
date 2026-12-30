/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rowsOf } from './chipRows';

const presets = ['1:00', '2:00', '3:00', '5:00', '10:00'].map((label) => ({ label }));
const rows = (screen: number, fontScale: number) => rowsOf(presets, { width: screen - 48, gap: 8, pad: 16, fontScale }).map((r) => r.length);

test("the timer's quick picks: one row on a 360 dp phone, three and two where the phone or its text leaves no room", () => {
  assert.deepEqual(rows(412, 1), [5]);
  assert.deepEqual(rows(360, 1), [5]);
  assert.deepEqual(rows(320, 1.3), [3, 2]);
  assert.deepEqual(rows(320, 2), [3, 2]);
});

test('a chip wider than the phone still gets a row', () => {
  assert.equal(rowsOf([{ label: 'x'.repeat(200) }], { width: 300, gap: 8, pad: 16, fontScale: 1 }).length, 1);
});
