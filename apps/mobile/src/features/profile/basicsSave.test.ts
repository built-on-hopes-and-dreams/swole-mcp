// The Basics step's save failures: a taken name asks for another; anything else says what whyFailed says.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CommandError } from '@swole/shared';
import { SavedNotShownError } from '../../data/engine';
import { basicsSaveFailure } from './basicsSave';

test('a taken name asks for another; other failures say what to do', () => {
  assert.equal(basicsSaveFailure(new CommandError('conflict', 'That already exists.', { path: ['username'], reason: 'taken' })), 'That username was just taken. Try another.');
  assert.equal(basicsSaveFailure(new SavedNotShownError()), new SavedNotShownError().message);
  assert.equal(basicsSaveFailure(new Error('offline')), 'Try again in a moment.');
});
