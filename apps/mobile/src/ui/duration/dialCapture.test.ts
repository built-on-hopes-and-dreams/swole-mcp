/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clockSec, createDialCapture, rowAtOffset, secClock, toCommit, valueAtOffset, wheelsBackTo } from './dialCapture';

// Wheels as the picker builds them: 1 blank row each end, step 5 for seconds.
const minutes = ['', ...Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0')), ''];
const seconds = ['', ...Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0')), ''];
const ROW = 36;

test('the centred number from a scroll offset, rounding to the nearest row', () => {
  assert.equal(valueAtOffset(seconds, 8 * ROW, ROW, 1), 40);
  assert.equal(valueAtOffset(seconds, 8 * ROW + ROW * 0.4, ROW, 1), 40);
  assert.equal(valueAtOffset(seconds, 8 * ROW + ROW * 0.6, ROW, 1), 45);
  assert.equal(valueAtOffset(seconds, 20 * ROW, ROW, 1), null); // past the end
});

test('a night is chosen in hours and minutes, and closing without a change saves nothing', () => {
  const night = (before: number | undefined, start = 8 * 3600) => createDialCapture({ start: before ?? start, maxSec: 16 * 3600, units: ['hours', 'minutes'] });
  const d = night(8 * 3600);
  assert.equal(toCommit({ before: 8 * 3600, shown: d.freeze(), cleared: false }), null);
  const hours = ['', ...Array.from({ length: 17 }, (_, i) => String(i)), ''];
  const e = night(8 * 3600);
  assert.deepEqual([e.unitOf(hours), e.unitOf(minutes)], ['hours', 'minutes']);
  e.scrolled('hours', 7);
  e.scrolled('minutes', 30);
  assert.equal(toCommit({ before: 8 * 3600, shown: e.freeze(), cleared: false }), 7.5 * 3600);
});

test('tap outside mid-fling keeps the step showing at the tap, not where the fling stops', () => {
  const shown: number[] = [];
  const d = createDialCapture({ start: 60, maxSec: 3599, onShow: (s) => shown.push(s) });
  const m = d.unitOf(minutes);
  const s = d.unitOf(seconds);
  assert.deepEqual([m, s], ['minutes', 'seconds']);
  // Flinging the minutes wheel from 1 down to 0, then the seconds wheel up through 30, 35, 40…
  d.scrolled(m, valueAtOffset(minutes, 0, ROW, 1));
  for (const step of [6, 7, 8]) d.scrolled(s, valueAtOffset(seconds, step * ROW, ROW, 1));
  assert.equal(d.value(), 40);
  assert.equal(d.freeze(), 40); // the tap
  // The fling carries on and settles at 55 after the tap: ignored.
  d.scrolled(s, valueAtOffset(seconds, 11 * ROW, ROW, 1));
  d.settled({ hours: 0, minutes: 0, seconds: 55 });
  assert.equal(d.value(), 40);
  assert.equal(d.freeze(), 40);
  assert.deepEqual(shown, [0, 30, 35, 40]);
});

test('a wheel never touched keeps its start value; settled values fill in the rest', () => {
  const d = createDialCapture({ start: 90, maxSec: 3599 });
  const m = d.unitOf(minutes);
  const s = d.unitOf(seconds);
  assert.equal(d.unitOf(minutes), 'minutes'); // the same list is the same wheel, even after a remount
  d.scrolled(s, 45);
  assert.equal(d.value(), 105); // 1 min (untouched) + 45 s
  d.settled({ hours: 0, minutes: 2, seconds: 0 });
  assert.equal(d.value(), 165); // seconds wheel still shows 45 (it moved since)
  d.scrolled(m, null); // blank row while overscrolling: ignored
  assert.equal(d.value(), 165);
});

test('hours wheel when the max is an hour or more; the total never passes the max', () => {
  const hours = ['', '0', '1', '2', ''];
  const d = createDialCapture({ start: 0, maxSec: 2 * 3600 });
  assert.deepEqual([d.unitOf(hours), d.unitOf(minutes), d.unitOf(seconds)], ['hours', 'minutes', 'seconds']);
  d.scrolled('hours', 2);
  d.scrolled('minutes', 30);
  assert.equal(d.value(), 2 * 3600);
});

test('what gets saved on close', () => {
  assert.equal(toCommit({ before: 60, shown: 40, cleared: false }), 40);
  assert.equal(toCommit({ before: 60, shown: 60, cleared: false }), null); // unchanged
  assert.equal(toCommit({ before: undefined, shown: 60, cleared: false }), 60); // first value
  assert.equal(toCommit({ before: 60, shown: 0, cleared: false }), null); // zero is not a duration
  assert.equal(toCommit({ before: 60, shown: 40, cleared: true }), null); // "No rest" pressed
});

test('wheels that settle past a 1-hour max go back to 1:00:00; within it they stay', () => {
  assert.deepEqual(wheelsBackTo({ hours: 1, minutes: 45, seconds: 0 }, 3600), { hours: 1, minutes: 0, seconds: 0 });
  assert.deepEqual(wheelsBackTo({ hours: 1, minutes: 0, seconds: 5 }, 3600), { hours: 1, minutes: 0, seconds: 0 });
  assert.equal(wheelsBackTo({ hours: 1, minutes: 0, seconds: 0 }, 3600), null);
  assert.equal(wheelsBackTo({ hours: 0, minutes: 59, seconds: 55 }, 3600), null);
  const d = createDialCapture({ start: 3000, maxSec: 3600 });
  d.settled({ hours: 1, minutes: 30, seconds: 0 });
  assert.equal(d.freeze(), 3600, 'what is saved never passes the max');
});

test('a clock: every hour row of either clock is that hour of the day, midnight and noon included', () => {
  const pad = ['', ''];
  // The hour wheel's rows as the picker builds them: 24-hour, and 12-hour with AM and PM.
  const h24 = [...pad, ...Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0')), ...pad];
  const h12 = [...pad, ...Array.from({ length: 24 }, (_, i) => `${i % 12 || 12} ${i < 12 ? 'AM' : 'PM'}`), ...pad];
  const mins = [...pad, ...Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0')), ...pad];
  for (const hours of [h24, h12])
    for (const [hour, minute, want] of [[0, 0, '00:00'], [12, 5, '12:05'], [22, 30, '22:30'], [23, 59, '23:59']] as const) {
      const d = createDialCapture({ start: clockSec('07:00'), maxSec: clockSec('23:59'), units: ['hours', 'minutes'] });
      const [h, m] = [d.unitOf(hours), d.unitOf(mins)];
      d.scrolled(h, rowAtOffset(hours, hour * ROW, ROW, 2));
      d.scrolled(m, rowAtOffset(mins, minute * ROW, ROW, 2));
      assert.equal(secClock(d.freeze()), want);
    }
  assert.equal(rowAtOffset(h12, 24 * ROW, ROW, 2), null, 'a blank row is no hour');
});
