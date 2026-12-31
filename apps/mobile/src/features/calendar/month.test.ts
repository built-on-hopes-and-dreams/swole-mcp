import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Workout } from '@swole/shared';
import { addMonths, monthGrid, trainingDays } from './month';

const w = (id: string, startedAt: string) => ({ id, startedAt }) as unknown as Workout;

test('months: step across years', () => {
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(addMonths('2026-01', -1), '2025-12');
});

test('grid: whole weeks from the Monday on or before the 1st, none without a day of the month', () => {
  const g = monthGrid('2026-12'); // 1 Dec 2026 is a Tuesday
  assert.equal(g.length, 35);
  assert.equal(monthGrid('2027-02', true).length, 42, 'a picker keeps its height');
  assert.equal(monthGrid('2027-02').length, 28, 'a February that starts on a Monday');
  assert.equal(monthGrid('2027-05').length, 42, 'a May that starts on a Saturday');
  assert.deepEqual(g[0], { day: '2026-11-30', inMonth: false });
  assert.deepEqual(g[1], { day: '2026-12-01', inMonth: true });
  assert.equal(g.filter((c) => c.inMonth).length, 31);
});

test('training days: by the day it started where the user is, in the order they started', () => {
  // 20:00 UTC on 16 Dec is 01:30 on 17 Dec in Kolkata.
  const days = trainingDays([w('b', '2026-12-17T08:00:00.000Z'), w('a', '2026-12-16T20:00:00.000Z')], 'Asia/Kolkata');
  assert.deepEqual([...days].map(([day, list]) => [day, list.map((x) => x.id)]), [['2026-12-17', ['a', 'b']]]);
});
