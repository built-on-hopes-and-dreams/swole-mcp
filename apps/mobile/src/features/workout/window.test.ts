/// <reference types="node" />
import { COUNTED_BY_DEFAULT } from '@swole/shared';
// Home's stats card (ADR 0067): which workouts a window holds, how it compares, and what it says when
// there is nothing to compare with.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { StatContext, Workout } from '@swole/shared';
import { comparedSince, moved, trainingWindow } from './window';

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-23T12:00:00Z');
const facts: StatContext['facts'] = () => ({ loadFraction: 0, bodyFraction: 0, metrics: ['load', 'reps'], muscles: [{ slug: 'mid-chest', share: 0.75 }, { slug: 'triceps', share: 0.25 }] }) as never;
const ctx = () => ({ facts, counted: COUNTED_BY_DEFAULT, bodyMassKg: 80 });
let n = 0;
const workout = (daysAgo: number, { minutes = 60, load = 100, reps = 10, distance }: { minutes?: number; load?: number; reps?: number; distance?: number } = {}): Workout => {
  const start = NOW - daysAgo * DAY;
  return {
    id: String(++n),
    startedAt: new Date(start).toISOString(),
    endedAt: new Date(start + minutes * 60_000).toISOString(),
    exercises: [{ id: 'e', exerciseId: 'x', metrics: ['load', 'reps', 'distance'], display: {}, sets: [{ id: 's', type: 'main', values: { load, reps, ...(distance ? { distance } : {}) }, doneAt: new Date(start).toISOString() }] }],
  } as unknown as Workout;
};

test('a window holds its own days, and is set against as many days before it', () => {
  const list = [workout(1), workout(6.9, { minutes: 30 }), workout(7.1), workout(13.9, { distance: 5000 }), workout(14.1, { load: 500 })];
  const w = trainingWindow(list, { now: NOW, days: 7, firstStart: list.at(-1)!.startedAt, ctx });
  assert.deepEqual(w.totals, { workouts: 2, volumeKg: 2000, durationMs: 90 * 60_000, distanceM: 0 });
  assert.deepEqual(w.change, { workouts: 0, volumeKg: 0, durationMs: -30 * 60_000, distanceM: -5000 });
  assert.deepEqual(w.work.get('mid-chest'), { left: 750, right: 750 });
  assert.equal(w.shortSince, null);
  // The first workout ever lies inside the days compared with: said, since they hold less.
  assert.equal(trainingWindow(list.slice(0, 3), { now: NOW, days: 7, firstStart: list[2]!.startedAt, ctx }).shortSince, list[2]!.startedAt);
  assert.equal(comparedSince(NOW, 7), NOW - 14 * DAY);
});

test('with nothing before the window there is no trend, never a made-up one; after a break the whole amount counts', () => {
  const mine = [workout(2)];
  assert.equal(trainingWindow(mine, { now: NOW, days: 7, firstStart: mine[0]!.startedAt, ctx }).change, null);
  assert.equal(trainingWindow([], { now: NOW, days: 7, firstStart: null, ctx }).change, null);
  const back = trainingWindow(mine, { now: NOW, days: 7, firstStart: new Date(NOW - 200 * DAY).toISOString(), ctx });
  assert.equal(back.change!.workouts, 1);
  assert.equal(back.change!.volumeKg, 1000);
});

test('a move reads as plus or minus, and as none when it is too small to read', () => {
  const kg = (x: number) => `${Math.round(x)} kg`;
  assert.deepEqual(moved(1240, kg), { text: '+1240 kg', up: true });
  assert.deepEqual(moved(-3, kg), { text: '−3 kg', up: false });
  assert.equal(moved(0, kg), null);
  assert.equal(moved(0.2, kg), null);
});
