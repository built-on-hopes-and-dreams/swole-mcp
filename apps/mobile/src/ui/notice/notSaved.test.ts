// What the user reads when a change didn't save (ADR 0081).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CommandError } from '@swole/shared';
import { ApiError } from '../../api/request';
import { whyNotSaved } from './notSaved';

test('a refusal says its rule, a fault never shows its own words, and an unreachable server is said as that', () => {
  assert.equal(whyNotSaved(new CommandError('conflict', 'That name is taken')), 'That name is taken');
  assert.match(whyNotSaved(new CommandError('stale', 'routines 3f is at version 4')), /changed somewhere else/);
  assert.match(whyNotSaved(new ApiError(0, 'Offline')), /connection/);
  assert.equal(whyNotSaved(new ApiError(409, 'You are friends already')), 'You are friends already');
  assert.match(whyNotSaved(new ApiError(502, 'Bad Gateway')), /server had a problem/);
  assert.doesNotMatch(whyNotSaved(new TypeError('x is undefined')), /undefined/);
});
