import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keptFor, liveDraftState } from './liveDraft';

const row = (version: string, deleted = false) => ({ version, deleted });

test('live draft: nothing to do while no other writer changed the root since the base', () => {
  assert.deepEqual(liveDraftState({ base: '10', kept: null, stored: row('10'), foreign: null, dirty: true }), { kind: 'current' });
  assert.deepEqual(liveDraftState({ base: '10', kept: null, stored: row('10'), foreign: '7', dirty: false }), { kind: 'current' });
  // The editor's own save moved the version: its echo is not someone else's change.
  assert.deepEqual(liveDraftState({ base: '10', kept: null, stored: row('14'), foreign: '7', dirty: true }), { kind: 'current' });
});

test('live draft: a root not saved yet has nothing elsewhere to follow', () => {
  assert.deepEqual(liveDraftState({ base: null, kept: null, stored: row('3'), foreign: '3', dirty: true }), { kind: 'current' });
});

test('live draft: changed elsewhere reloads a draft with no changes and asks about one with changes', () => {
  assert.deepEqual(liveDraftState({ base: '10', kept: null, stored: row('12'), foreign: '12', dirty: false }), { kind: 'reload' });
  assert.deepEqual(liveDraftState({ base: '10', kept: null, stored: row('12'), foreign: '12', dirty: true }), { kind: 'changed', version: '12' });
  // Change numbers compare as numbers, not text.
  assert.deepEqual(liveDraftState({ base: '9', kept: null, stored: row('10'), foreign: '10', dirty: true }), { kind: 'changed', version: '10' });
});

test('live draft: deleted elsewhere asks, with changes or without', () => {
  assert.deepEqual(liveDraftState({ base: '10', kept: null, stored: row('12', true), foreign: '12', dirty: false }), { kind: 'deleted', version: '12' });
  assert.deepEqual(liveDraftState({ base: '10', kept: null, stored: null, foreign: null, dirty: true }), { kind: 'deleted', version: null });
});

test('live draft: keep mine stays quiet until the root changes again', () => {
  const changed = liveDraftState({ base: '10', kept: null, stored: row('12'), foreign: '12', dirty: true });
  const kept = keptFor(changed);
  assert.equal(kept, '12');
  assert.deepEqual(liveDraftState({ base: '10', kept, stored: row('12'), foreign: '12', dirty: true }), { kind: 'current' });
  assert.deepEqual(liveDraftState({ base: '10', kept, stored: row('15'), foreign: '15', dirty: true }), { kind: 'changed', version: '15' });
  const gone = liveDraftState({ base: '10', kept: null, stored: null, foreign: null, dirty: true });
  assert.equal(keptFor(gone), '');
  assert.deepEqual(liveDraftState({ base: '10', kept: '', stored: null, foreign: null, dirty: true }), { kind: 'current' });
  assert.equal(keptFor({ kind: 'current' }), null);
});
