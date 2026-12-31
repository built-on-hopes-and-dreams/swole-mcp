/// <reference types="node" />
// What a link opens (app/+native-intent): a friend's web invite goes to their profile without the page between, a broken one to the search.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { env } from '../../lib/env';
import { redirectSystemPath } from '../../app/+native-intent';
import { pendingRoute } from '../notifications/route';

test('an invite tapped anywhere opens the friend, from a cold start too, and a cut one opens the search', () => {
  assert.equal(redirectSystemPath({ path: `${env.apiBaseUrl}/u/Swole_Boi?ref=chat`, initial: true }), '/');
  assert.deepEqual(pendingRoute.take(), { kind: 'profile', username: 'swole_boi' });
  assert.equal(redirectSystemPath({ path: `${env.apiBaseUrl}/u/swole_boi`, initial: false }), null);
  assert.deepEqual(pendingRoute.take(), { kind: 'profile', username: 'swole_boi' });
  assert.equal(redirectSystemPath({ path: `${env.apiBaseUrl}/u/x`, initial: false }), '/social/search');
  assert.equal(pendingRoute.take(), null);
});
