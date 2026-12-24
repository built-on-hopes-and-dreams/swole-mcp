import assert from 'node:assert/strict';
import { evenWork } from './sides.ts';
import { test } from 'node:test';
import { MUSCLE_TOP_LEVEL_GROUP_IDS } from './slugs.ts';
import { RADAR_AXES, radarAxisOf, radarOf } from './radar.ts';

test('every muscle group is on exactly one corner of the radar', () => {
  const placed = RADAR_AXES.flatMap((a) => [...a.groups]);
  assert.deepEqual([...placed].sort(), [...MUSCLE_TOP_LEVEL_GROUP_IDS].sort());
  assert.equal(new Set(placed).size, placed.length);
  assert.throws(() => radarAxisOf('tail'));
});

test('the corners share out all the work, and none is made up when there was none', () => {
  const r = radarOf(new Map([['mid-chest', evenWork(60)], ['biceps-long-head', { left: 20, right: 0 }], ['triceps-long-head', evenWork(20)]]));
  assert.equal(r.find((a) => a.id === 'chest')!.share, 0.6);
  assert.equal(r.find((a) => a.id === 'arms')!.share, 0.4);
  assert.ok(Math.abs(r.reduce((s, a) => s + a.share, 0) - 1) < 1e-9);
  assert.ok(radarOf(new Map()).every((a) => a.share === 0));
});
