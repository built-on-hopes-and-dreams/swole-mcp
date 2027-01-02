import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { OWNED_TABLES, SYNC_PROTOCOL } from './index.ts';

/** Each protocol, and the synced tables it covers (their names, sorted, as one hash). A new set of tables is a new protocol: add a line, never change one. */
const TABLES: Record<number, string> = { 3: '1d7095dc7ac2', 4: '27fd3a3f6c66', 5: '27fd3a3f6c66' };

test('a synced table added, renamed or dropped raises SYNC_PROTOCOL: an app from before cannot store its rows (ADR 0085)', () => {
  const names = OWNED_TABLES.map((t) => t.name).sort().join(' ');
  assert.equal(createHash('sha256').update(names).digest('hex').slice(0, 12), TABLES[SYNC_PROTOCOL]);
});
