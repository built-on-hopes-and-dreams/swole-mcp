import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIVE_EVENTS, liveTopic } from './live.ts';

test('live topic and the sync payload', () => {
  assert.equal(liveTopic('abc'), 'user:abc');
  const mine = '00000000-0000-4000-8000-0000000000c1';
  assert.deepEqual(LIVE_EVENTS.sync.parse({ seq: 3, clientId: mine }), { seq: 3, clientId: mine });
  assert.deepEqual(LIVE_EVENTS.sync.parse({ seq: 3, clientId: null }), { seq: 3, clientId: null });
  assert.equal(LIVE_EVENTS.sync.safeParse({ seq: -1, clientId: null }).success, false);
  assert.equal(LIVE_EVENTS.social.safeParse({ any: 1 }).success, true);
});

test('the editing payload names the agent and each aggregate with its version (a change number) before', () => {
  const ok = { by: 'Claude', docs: [{ entity: 'template', id: 't1', base: '41' }, { entity: 'workout', id: 'w1', base: null }] };
  assert.deepEqual(LIVE_EVENTS.editing.parse(ok), ok);
  assert.equal(LIVE_EVENTS.editing.safeParse({ ...ok, by: '' }).success, false);
  assert.equal(LIVE_EVENTS.editing.safeParse({ ...ok, docs: [] }).success, false);
});
