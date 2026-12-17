import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIVE_EVENTS, liveTopic } from './live.ts';

test('live topic and the sync payload', () => {
  assert.equal(liveTopic('abc'), 'user:abc');
  assert.deepEqual(LIVE_EVENTS.sync.parse({ seq: 3 }), { seq: 3 });
  assert.equal(LIVE_EVENTS.sync.safeParse({ seq: -1 }).success, false);
  assert.equal(LIVE_EVENTS.social.safeParse({ any: 1 }).success, true);
});
