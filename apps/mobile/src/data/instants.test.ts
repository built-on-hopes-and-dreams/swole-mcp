// Instants on the phone (ADR 0047): every timestamptz the mirror holds is the canonical instant (UTC
// with milliseconds, as the API sends rows), and every value a read compares with one is bound the
// same way, so the phone filters and orders times by instant, as Postgres does, whatever offset each
// was written at. The offset where it happened stays in the row's utc_offset_min.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { latestQuery } from '@swole/shared';
import { testEngine } from '../../test/node-sqlite';
import { sameStored } from './rows';

const OWNER = '00000000-0000-4000-8000-00000000ab02';

test('weigh-ins written at mixed offsets: stored as one form, read in time order, filtered by instant', async () => {
  const { engine, sql } = testEngine(OWNER, { now: () => new Date('2026-12-19T16:00:00.000Z') });
  sql.runSync(`INSERT INTO main.data_sources (owner_id, id, kind, package_name, label, seq, version) VALUES (?, ?, 'manual', NULL, 'Manual', 1, 1)`, OWNER, randomUUID());
  // In time order: 04:30Z, 09:00Z, 09:30Z, 12:00Z. As text the order would be 09:30Z, 09:00Z, 12:00Z, 04:30Z.
  const logged = [
    ['2026-12-19T10:00:00+05:30', 70],
    ['2026-12-19T01:00:00-08:00', 71],
    ['2026-12-19T09:30:00.000+00:00', 72],
    ['2026-12-19T12:00:00Z', 73],
  ] as const;
  for (const [at, massKg] of logged) await engine.run('log_weight', { at, massKg });
  const stored = sql.getAllSync<{ at: string; utc_offset_min: number }>('SELECT at, utc_offset_min FROM body_measurements ORDER BY value');
  assert.deepEqual(
    stored.map((r) => [r.at, r.utc_offset_min]),
    [
      ['2026-12-19T04:30:00.000Z', 330],
      ['2026-12-19T09:00:00.000Z', -480],
      ['2026-12-19T09:30:00.000Z', 0],
      ['2026-12-19T12:00:00.000Z', 0],
    ],
    'one stored form; the offset kept beside it',
  );
  const masses = (rows: readonly Record<string, unknown>[]) => rows.map((r) => r.value);
  assert.deepEqual(masses(engine.read('body_measurements', {}, [['at', 'asc']])), [70, 71, 72, 73]);
  assert.deepEqual(masses(engine.read('body_measurements', {}, [['at', 'desc']])), [73, 72, 71, 70]);
  // Bounds written at other offsets compare by instant: 09:00Z is "14:30+05:30"; 09:30Z is "01:30-08:00".
  assert.deepEqual(masses(engine.read('body_measurements', { at: { lte: '2026-12-19T14:30:00+05:30' } }, [['at', 'asc']])), [70, 71]);
  assert.deepEqual(masses(engine.read('body_measurements', { at: { gt: '2026-12-19T14:30:00+05:30', lt: '2026-12-19T04:00:00-08:00' } })), [72]);
  assert.deepEqual(masses(engine.read('body_measurements', { at: '2026-12-19T01:30:00-08:00' })), [72], 'equal is the same instant');
  // The body-weight rule the finish and the live medals share: the latest by an instant written at -08:00.
  const q = latestQuery('weight', '2026-12-19T01:45:00-08:00');
  assert.deepEqual(masses(engine.read('body_measurements', q.where, q.order, 1)), [72]);
  // The domain value keeps the offset it was written at.
  const [first] = engine.aggregates('body_measurement', {}, [['at', 'asc']]);
  assert.equal(first!.value.at, '2026-12-19T10:00:00.000+05:30');
  // The same instant at another offset is no change to write.
  assert.ok(sameStored('body_measurements', 'at', '2026-12-19T10:00:00+05:30', '2026-12-19T04:30:00.000Z'));
});
