import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIVE_EVENTS, liveTopic } from './live.ts';

test('live topic and the sync payload', () => {
  assert.equal(liveTopic('abc'), 'user:abc');
  assert.deepEqual(LIVE_EVENTS.sync.parse({ seq: 3 }), { seq: 3 });
  assert.equal(LIVE_EVENTS.sync.safeParse({ seq: -1 }).success, false);
  assert.equal(LIVE_EVENTS.social.safeParse({ any: 1 }).success, true);
});

test('the editing payload names the agent and each document with its version before', () => {
  const ok = { by: 'Claude', docs: [{ entity: 'template', id: 't1', base: '2026-12-17T10:00:00.000Z' }, { entity: 'workout', id: 'w1', base: null }] };
  assert.deepEqual(LIVE_EVENTS.editing.parse(ok), ok);
  assert.equal(LIVE_EVENTS.editing.safeParse({ ...ok, by: '' }).success, false);
  assert.equal(LIVE_EVENTS.editing.safeParse({ ...ok, docs: [] }).success, false);
  assert.equal(LIVE_EVENTS.editing.safeParse({ by: 'Claude', docs: [{ entity: 'nope', id: 'x', base: null }] }).success, false);
});
