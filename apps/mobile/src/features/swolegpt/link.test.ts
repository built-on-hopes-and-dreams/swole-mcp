/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importLink } from './link';

test('only a sign-in that comes back opens the import, and a friend’s name is no such link', () => {
  for (const own of ['swole://profile/swolegpt', '/profile/swolegpt/zone', 'swole:///swolegpt'])
    assert.deepEqual([importLink(own, true), importLink(own, false)], ['/', null], own);
  assert.equal(importLink('swole://swolegpt/return?code=c&state=s', true), '/profile/swolegpt?code=c&state=s');
  assert.equal(importLink('swole://swolegpt/return?code=c&state=s', false), null);
  for (const other of ['swole://u/swolegpt_fan', 'swole://u/swolegpt', 'swole://notification/workout', '/library'])
    for (const initial of [true, false]) assert.equal(importLink(other, initial), undefined, other);
});
