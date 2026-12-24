import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TIMER_STARTERS, cuesOf, spokenTime, timerSchema } from './timers.ts';

const at = (cues: { atSec: number; text: string }[]) => cues.map((c) => `${c.atSec}: ${c.text}`);
const base = { direction: 'up' as const, everySec: null, countdownSec: 0, checkpoints: [] };

test('times are said as people say them', () => {
  assert.equal(spokenTime(116), '1 minute 56 seconds');
  assert.equal(spokenTime(10), '10 seconds');
  assert.equal(spokenTime(1), '1 second');
  assert.equal(spokenTime(120), '2 minutes');
  assert.equal(spokenTime(3661), '1 hour 1 minute 1 second');
});

test('a stopwatch says the time done, its goal once reached, and goes on after it', () => {
  const cues = cuesOf({ ...base, everySec: 15, countdownSec: 5, checkpoints: [{ atSec: 50, say: 'Keep going' }] }, 60);
  assert.deepEqual(at(cues).slice(0, 8), ['15: 15 seconds', '30: 30 seconds', '45: 45 seconds', '50: 50 seconds. Keep going', '55: 5', '56: 4', '61: 1 minute. Goal reached', '75: 1 minute 15 seconds']);
  const open = cuesOf({ ...base, everySec: 600 }, null);
  assert.deepEqual([open.length, open.at(-1)!.text], [6, '1 hour']);
});

test('a countdown says the time left, latest first, and nothing over the last beeps', () => {
  const cues = cuesOf({ ...base, direction: 'down', everySec: 30, countdownSec: 5, checkpoints: [{ atSec: 10, say: '' }, { atSec: 2, say: 'Now' }, { atSec: 200, say: '' }] }, 90);
  assert.deepEqual(at(cues), ['60: 1 minute', '30: 30 seconds', '10: 10 seconds', '5: 5', '4: 4']);
});

test('starters are valid timers; a countdown needs a length', () => {
  const now = '2026-12-24T04:00:00.000Z';
  for (const s of TIMER_STARTERS) assert.ok(timerSchema.safeParse({ ...s, id: crypto.randomUUID(), createdAt: now, updatedAt: now }).success, s.name);
  assert.ok(!timerSchema.safeParse({ ...TIMER_STARTERS[2]!, durationSec: null, id: crypto.randomUUID(), createdAt: now, updatedAt: now }).success);
});
