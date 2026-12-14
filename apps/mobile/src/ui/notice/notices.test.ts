import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNotices } from './notices.ts';

test('notices: same key replaces in place, same group drops the older one, dismiss removes', () => {
  const n = createNotices();
  n.show({ key: 'a', title: 'A' });
  n.show({ key: 'x', title: 'X' });
  n.show({ key: 'a', title: 'A2' });
  assert.deepEqual(n.getState().queue.map((q) => q.title), ['A2', 'X']);
  n.show({ key: 'r1', group: 'records', title: 'Gold' });
  n.show({ key: 'r2', group: 'records', title: 'Silver' });
  assert.deepEqual(n.getState().queue.map((q) => q.key), ['a', 'x', 'r2']);
  n.dismiss('r2');
  n.dismiss('nope');
  assert.deepEqual(n.getState().queue.map((q) => q.key), ['a', 'x']);
  n.clear();
  assert.equal(n.getState().queue.length, 0);
});
