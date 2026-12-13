/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHapticPace } from './hapticPace';

test('stream kinds are paced; one-off kinds always play', () => {
  let t = 0;
  const played: string[] = [];
  const fire = createHapticPace<'dial' | 'key'>({ play: (k) => played.push(k), minGapMs: { dial: 35 }, now: () => t });
  // A fling: a step every 10 ms for 100 ms plays at 0, 40, 80 only.
  for (t = 0; t <= 100; t += 10) fire('dial');
  assert.deepEqual(played, ['dial', 'dial', 'dial']);
  // Slow turning: every step plays.
  played.length = 0;
  for (t = 200; t <= 400; t += 50) fire('dial');
  assert.equal(played.length, 5);
  // Fast typing is never skipped.
  played.length = 0;
  for (let i = 0; i < 5; i++) fire('key');
  assert.equal(played.length, 5);
});
