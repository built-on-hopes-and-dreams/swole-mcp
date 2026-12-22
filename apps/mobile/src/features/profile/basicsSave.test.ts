// The Basics step's save failures: a username the server saved but the phone hasn't shown yet is
// kept and locked; a taken one asks for another; anything else shows its message.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CommandError } from '@swole/shared';
import { SavedNotShownError } from '../../data/engine';
import { basicsSaveFailure } from './basicsSave';

test('saved but not shown keeps the name; taken asks for another; other failures show their message', () => {
  assert.deepEqual(basicsSaveFailure(new SavedNotShownError()), { message: new SavedNotShownError().message, keepName: true });
  assert.deepEqual(basicsSaveFailure(new CommandError('conflict', 'That already exists.', { path: ['username'], reason: 'taken' })), {
    message: 'That username was just taken. Try another.',
    keepName: false,
  });
  assert.deepEqual(basicsSaveFailure(new Error('offline')), { message: 'offline', keepName: false });
});
