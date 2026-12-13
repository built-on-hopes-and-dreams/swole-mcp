// Checks plugins/withScreenTransitions.js: its resources still override real react-native-screens
// resources, and the spring curve is a valid Android pathInterpolator path.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { files } = require('../plugins/withScreenTransitions.js');
const { springAt, springPath } = require('../plugins/springCurve.js');

test('every anim it writes replaces one react-native-screens ships', () => {
  const lib = require.resolve('react-native-screens/package.json').replace(/package\.json$/, 'android/src/main/res/base/');
  const anims = Object.keys(files).filter((f) => f.startsWith('anim/'));
  assert.equal(anims.length, 4);
  for (const f of anims) assert.ok(existsSync(lib + f), `react-native-screens has no ${f}; the override would do nothing`);
});

test('the spring path starts at 0,0, ends at 1,1 and only moves forward in time', () => {
  const pts = springPath().split(' ').map((p) => p.slice(1).split(',').map(Number));
  assert.deepEqual(pts[0], [0, 0]);
  assert.deepEqual(pts.at(-1), [1, 1]);
  for (let i = 1; i < pts.length; i++) assert.ok(pts[i][0] > pts[i - 1][0], `x goes back at point ${i}`);
});

test('the spring overshoots a little and is mostly there by mid-way', () => {
  const opts = { dampingRatio: 0.8, settle: 0.002 };
  let peak = 0;
  for (let i = 0; i <= 1000; i++) peak = Math.max(peak, springAt(i / 1000, opts));
  assert.ok(peak > 1.01 && peak < 1.025, `overshoot ${((peak - 1) * 100).toFixed(2)}%`);
  assert.ok(springAt(0.45, opts) > 0.95);
});
