import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Workout } from '@swole/shared';
import { addMonths, effortOf, monthGrid, monthTotals, trainingDays } from './month';

const w = (id: string, startedAt: string, done: number, open = 0) =>
  ({
    id,
    startedAt,
    exercises: [{ sets: [...Array(done).fill({ doneAt: startedAt }), ...Array(open).fill({ doneAt: null })] }],
  }) as unknown as Workout;

test('months: step across years', () => {
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(addMonths('2026-01', -1), '2025-12');
});

test('grid: six weeks from the Monday on or before the 1st', () => {
  const g = monthGrid('2026-12'); // 1 Dec 2026 is a Tuesday
  assert.equal(g.length, 42);
  assert.deepEqual(g[0], { day: '2026-11-30', inMonth: false });
  assert.deepEqual(g[1], { day: '2026-12-01', inMonth: true });
  assert.equal(g.filter((c) => c.inMonth).length, 31);
});

test('training days: by the day it started where the user is, sets summed', () => {
  // 20:00 UTC on 16 Dec is 01:30 on 17 Dec in Kolkata.
  const days = trainingDays([w('b', '2026-12-17T08:00:00.000Z', 4, 2), w('a', '2026-12-16T20:00:00.000Z', 3)], 'Asia/Kolkata');
  assert.deepEqual([...days.keys()], ['2026-12-17']);
  assert.deepEqual(days.get('2026-12-17')!.workouts.map((x) => x.id), ['a', 'b']);
  assert.equal(days.get('2026-12-17')!.sets, 7);
  assert.deepEqual(monthTotals(days, '2026-12'), { workouts: 2, days: 1, busiest: 7 });
  assert.deepEqual(monthTotals(days, '2026-11'), { workouts: 0, days: 0, busiest: 7 });
});

test('effort: steps against the busiest day, never zero on a trained day', () => {
  const day = (sets: number) => ({ workouts: [w('x', '2026-12-01T00:00:00.000Z', sets)], sets });
  assert.equal(effortOf(undefined, 10, 4), 0);
  assert.equal(effortOf(day(10), 10, 4), 1);
  assert.equal(effortOf(day(3), 10, 4), 0.5);
  assert.equal(effortOf(day(0), 10, 4), 0.25);
  assert.equal(effortOf(day(0), 0, 4), 0.25);
});

test('busiest: a day of the next month on the page counts, so no fill passes the full accent', () => {
  // 30 Nov shows on December's page, and out-trains every December day.
  const days = trainingDays([w('a', '2026-11-30T08:00:00.000Z', 20), w('b', '2026-12-02T08:00:00.000Z', 5)], 'UTC');
  const { busiest } = monthTotals(days, '2026-12');
  assert.equal(busiest, 20);
  assert.equal(effortOf(days.get('2026-11-30'), busiest, 4), 1);
  assert.equal(effortOf(days.get('2026-12-02'), busiest, 4), 0.25);
  assert.equal(effortOf(days.get('2026-11-30'), 5, 4), 1);
});
