import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keptFor, liveDraftState } from './liveDraft';

const V1 = '2026-12-17T08:00:00.000Z';
const V2 = '2026-12-17T08:05:00.000Z';
const V3 = '2026-12-17T08:09:00.000Z';
const row = (version: string, deleted = false) => ({ version, deleted });

test('live draft: nothing to do while the stored version is the one copied', () => {
  assert.deepEqual(liveDraftState({ base: V1, kept: null, stored: row(V1), dirty: false }), { kind: 'current' });
  assert.deepEqual(liveDraftState({ base: V1, kept: null, stored: row(V1), dirty: true }), { kind: 'current' });
  // The same instant written differently (server stamp vs ISO) is the same version.
  assert.deepEqual(liveDraftState({ base: V1, kept: null, stored: row('2026-12-17T08:00:00Z'), dirty: false }), { kind: 'current' });
});

test('live draft: a record not saved yet has nothing elsewhere to follow', () => {
  assert.deepEqual(liveDraftState({ base: null, kept: null, stored: row(V2), dirty: true }), { kind: 'current' });
  assert.deepEqual(liveDraftState({ base: undefined, kept: null, stored: null, dirty: false }), { kind: 'current' });
});

test('live draft: changed elsewhere reloads a draft with no changes and asks about one with changes', () => {
  assert.deepEqual(liveDraftState({ base: V1, kept: null, stored: row(V2), dirty: false }), { kind: 'reload' });
  assert.deepEqual(liveDraftState({ base: V1, kept: null, stored: row(V2), dirty: true }), { kind: 'changed', version: V2 });
});

test('live draft: deleted elsewhere asks, with changes or without', () => {
  assert.deepEqual(liveDraftState({ base: V1, kept: null, stored: row(V2, true), dirty: false }), { kind: 'deleted', version: V2 });
  assert.deepEqual(liveDraftState({ base: V1, kept: null, stored: row(V2, true), dirty: true }), { kind: 'deleted', version: V2 });
  assert.deepEqual(liveDraftState({ base: V1, kept: null, stored: null, dirty: true }), { kind: 'deleted', version: null });
});

test('live draft: keep mine stays quiet until the record changes again', () => {
  const changed = liveDraftState({ base: V1, kept: null, stored: row(V2), dirty: true });
  const kept = keptFor(changed);
  assert.equal(kept, V2);
  assert.deepEqual(liveDraftState({ base: V1, kept, stored: row(V2), dirty: true }), { kind: 'current' });
  assert.deepEqual(liveDraftState({ base: V1, kept, stored: row(V3), dirty: true }), { kind: 'changed', version: V3 });
  // A record gone from the phone: kept as '' stays quiet.
  const gone = liveDraftState({ base: V1, kept: null, stored: null, dirty: true });
  assert.equal(keptFor(gone), '');
  assert.deepEqual(liveDraftState({ base: V1, kept: '', stored: null, dirty: true }), { kind: 'current' });
  assert.equal(keptFor({ kind: 'current' }), null);
});
