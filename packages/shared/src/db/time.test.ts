// Times written at the offset where they happened (lifestyle 2.3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalInstant, compareInstants, isoAtOffset, localIsoTime, offsetOf } from './time.ts';

test('an instant has one stored form, UTC with milliseconds, whatever offset it was written at; instants order by time', () => {
  assert.equal(canonicalInstant('2026-12-19T10:00:00+05:30'), '2026-12-19T04:30:00.000Z');
  assert.equal(canonicalInstant('2026-12-19T04:30:00.000+00:00'), '2026-12-19T04:30:00.000Z');
  assert.equal(canonicalInstant('2026-12-19T04:30:00.123456Z'), '2026-12-19T04:30:00.123Z', 'as Postgres microseconds reach the wire');
  assert.throws(() => canonicalInstant('soon'), RangeError);
  // As text these sort the wrong way round; as instants they don't.
  const times = ['2026-12-19T10:00:00+05:30', '2026-12-19T09:00:00Z', '2026-12-19T04:30:00+00:00', '2026-12-19T01:00:00-08:00'];
  assert.deepEqual([...times].sort(compareInstants), ['2026-12-19T10:00:00+05:30', '2026-12-19T04:30:00+00:00', '2026-12-19T09:00:00Z', '2026-12-19T01:00:00-08:00']);
  assert.equal(compareInstants('2026-12-19T10:00:00+05:30', '2026-12-19T04:30:00.000Z'), 0);
});

test('localIsoTime writes the clock at its own offset, the same instant', () => {
  const d = new Date('2026-12-19T20:10:00.000Z');
  const s = localIsoTime(d);
  assert.equal(Date.parse(s), d.getTime());
  assert.equal(offsetOf(s), 0 - d.getTimezoneOffset() || 0);
  assert.equal(isoAtOffset('2026-12-19T20:10:00.000Z', 330), '2026-12-20T01:40:00.000+05:30');
  assert.equal(offsetOf('2026-12-20T01:40:00.000+05:30'), 330);
});
