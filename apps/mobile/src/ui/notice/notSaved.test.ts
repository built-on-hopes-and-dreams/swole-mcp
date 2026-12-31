// What the user reads when a change didn't save (ADR 0081).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onlineManager } from '@tanstack/react-query';
import { CommandError } from '@swole/shared';
import { ApiError } from '../../api/request';
import { Said } from '../../lib/said';
import { whyFailed } from './notSaved';

test('a refusal says its rule; anything else says what to do now, never what broke or where', (t) => {
  assert.equal(whyFailed(new CommandError('conflict', 'That name is taken')), 'That name is taken');
  assert.match(whyFailed(new CommandError('stale', 'routines 3f is at version 4')), /changed somewhere else/);
  assert.equal(whyFailed(new ApiError(409, 'You are friends already')), 'You are friends already');
  assert.equal(whyFailed(new Said('The camera isn’t open.')), 'The camera isn’t open.');
  assert.match(whyFailed(new Error('database or disk is full')), /out of space/);
  assert.match(whyFailed(new Error('write failed: ENOSPC (No space left on device)')), /out of space/);
  // The API's own words name the server, versions and rows.
  assert.equal(whyFailed(new ApiError(426, 'This version of Swole is too old for the server.', 'upgrade_required')), 'Update Swole, then try again.');
  assert.match(whyFailed(new ApiError(404, 'No template with id 3f', 'not_found')), /deleted in the meantime/);
  assert.equal(whyFailed(new ApiError(418, '')), 'Try again in a moment.');
  for (const e of [new ApiError(0, 'Offline'), new ApiError(502, 'Bad Gateway'), new TypeError('x is undefined'), new CommandError('internal', 'retry with the same idempotencyKey'), 'text', null])
    assert.equal(whyFailed(e), 'Try again in a moment.');
  onlineManager.setOnline(false);
  t.after(() => onlineManager.setOnline(true));
  assert.equal(whyFailed(new ApiError(0, 'Offline')), "You're offline. Connect, then try again.");
});
