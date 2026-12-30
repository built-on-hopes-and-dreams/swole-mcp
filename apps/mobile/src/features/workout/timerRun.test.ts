import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runFrom, soundsOf, startsAt, timedSec, type TimerRun } from './timerRun';

const NOW = 1_000_000;
const voiceless = { direction: 'up' as const, everySec: null, countdownSec: 0, checkpoints: [] };
const at = (r: TimerRun, now = NOW) => soundsOf(r, now)!;

test('a plain countdown beeps at its end, a plain stopwatch plays nothing', () => {
  assert.deepEqual(at({ workoutId: 'w', mode: 'countdown', endsAt: NOW + 90_000, total: 90 }), { beeps: [NOW + 90_000], cues: [] });
  assert.equal(soundsOf({ workoutId: 'w', mode: 'stopwatch', since: NOW }, NOW), null);
});

test('a stopwatch with a voice beeps in, says the time from its start, and says when the goal is reached', () => {
  const carry = { name: 'Carry', direction: 'up' as const, durationSec: 60, leadSec: 5, everySec: 15, countdownSec: 5, checkpoints: [{ atSec: 50, say: 'Keep going' }] };
  const r = runFrom(carry, { workoutId: 'w', now: NOW });
  const start = NOW + 5000;
  assert.equal(startsAt(r), start);
  const s = at(r);
  assert.deepEqual(s.beeps, [start, start + 60_000]);
  assert.deepEqual(s.cues.map((c) => [(c.at - start) / 1000, c.say]).slice(0, 4), [[15, '15 seconds'], [30, '30 seconds'], [45, '45 seconds'], [50, '50 seconds. Keep going']]);
  assert.ok(s.cues.some((c) => c.at === start + 61_000 && c.say === '1 minute. Goal reached'));
});

test("the set's own target counts before the timer's length, and a rest after it is beeped with the phone locked", () => {
  const hold = { name: 'Hold', direction: 'down' as const, durationSec: 120, leadSec: 5, everySec: 30, countdownSec: 10, checkpoints: [] };
  const r = runFrom(hold, { workoutId: 'w', now: NOW, targetSec: 45, thenRestSec: 60, set: { exerciseId: 'e', setId: 's' } });
  const end = NOW + 50_000;
  assert.deepEqual(at(r).beeps, [NOW + 5000, end, end + 60_000]);
  assert.deepEqual(at(r).cues[0], { at: end - 30_000, say: '30 seconds' });
  assert.equal(timedSec(r, NOW + 3000), 0, 'getting into place is not part of the set');
  assert.equal(timedSec(r, NOW + 25_900), 20);
  assert.equal(timedSec(r, end + 99_000), 45);
});

test('stopped, it plays nothing; going on, it says only what is still ahead', () => {
  const r: TimerRun = { workoutId: 'w', mode: 'stopwatch', since: NOW, voice: { ...voiceless, everySec: 10 } };
  assert.equal(soundsOf({ ...r, pausedAt: NOW + 12_000 }, NOW + 12_000), null);
  assert.equal(timedSec({ ...r, pausedAt: NOW + 12_700 }, NOW + 99_000), 12);
  assert.deepEqual(at(r, NOW + 25_000).cues[0], { at: NOW + 30_000, say: '30 seconds' });
});
