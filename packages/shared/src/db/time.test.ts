// Times written at the offset where they happened (lifestyle 2.3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isoAtOffset, localIsoTime, offsetOf } from './time.ts';

test('localIsoTime writes the clock at its own offset, the same instant', () => {
  const d = new Date('2026-12-19T20:10:00.000Z');
  const s = localIsoTime(d);
  assert.equal(Date.parse(s), d.getTime());
  assert.equal(offsetOf(s), 0 - d.getTimezoneOffset() || 0);
  assert.equal(isoAtOffset('2026-12-19T20:10:00.000Z', 330), '2026-12-20T01:40:00.000+05:30');
  assert.equal(offsetOf('2026-12-20T01:40:00.000+05:30'), 330);
});
