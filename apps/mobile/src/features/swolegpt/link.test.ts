/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importLink } from './link';

test('a link of the import opens it only while it is open, and a friend’s name is no such link', () => {
  for (const own of ['swole://swolegpt/return?code=c&state=s', 'swole://profile/swolegpt', '/profile/swolegpt/zone', 'swole:///swolegpt'])
    assert.deepEqual([importLink(own, true, false), importLink(own, false, false)], ['/', null], own);
  assert.equal(importLink('swole://swolegpt/return?code=c&state=s', true, true), '/profile/swolegpt?code=c&state=s');
  assert.equal(importLink('swole://swolegpt/return?code=c&state=s', false, true), null);
  assert.equal(importLink('swole://profile/swolegpt', false, true), 'swole://profile/swolegpt');
  for (const other of ['swole://u/swolegpt_fan', 'swole://u/swolegpt', 'swole://notification/workout', '/library'])
    for (const open of [true, false]) assert.equal(importLink(other, true, open), undefined, other);
});
