import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayDate, shortDate, yearDate } from './dates';

const now = new Date('2026-12-31T09:00:00');

test('a date reads the same way everywhere: the day, the month in letters, a year only when it is another one', () => {
  assert.equal(dayDate('2026-12-31', now), 'Thu, 31 Dec');
  assert.equal(dayDate(new Date('2026-12-31T23:59:00'), now), 'Thu, 31 Dec');
  assert.equal(dayDate('2025-12-31', now), 'Wed, 31 Dec 2025');
  assert.equal(shortDate('2026-01-01', now), '1 Jan');
  assert.equal(shortDate('2027-01-01', now), '1 Jan 2027');
  assert.equal(yearDate('2026-12-31'), '31 Dec 2026');
});
