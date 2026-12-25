import { test } from 'node:test';
import assert from 'node:assert/strict';
import { notificationPath, parseNotificationPath } from './notifications.ts';

const id = '3f1c7a7e-2b1a-4c55-9d3e-1a2b3c4d5e6f';

test('notification paths round-trip', () => {
  for (const r of [{ kind: 'active-workout' as const }, { kind: 'routine' as const, id }, { kind: 'home' as const }, { kind: 'activity' as const }, { kind: 'lifestyle' as const, reminder: 'weigh_in' as const }]) {
    assert.deepEqual(parseNotificationPath(notificationPath(r)), r);
    assert.deepEqual(parseNotificationPath(`swole://${notificationPath(r)}`), r);
    assert.deepEqual(parseNotificationPath(`/${notificationPath(r)}?x=1`), r);
  }
});

test('other links are not notifications; broken ones go home', () => {
  assert.equal(parseNotificationPath('swole://auth/callback?code=1'), null);
  assert.equal(parseNotificationPath('/workout/active'), null);
  assert.deepEqual(parseNotificationPath('notification/routine/not-a-uuid'), { kind: 'home' });
  assert.deepEqual(parseNotificationPath('notification/friends/abc'), { kind: 'home' });
  assert.deepEqual(parseNotificationPath('notification/lifestyle/nap'), { kind: 'home' });
});
