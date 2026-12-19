import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChangeSummary } from '@swole/shared';
import { AGENT_RECENT_CHANGES } from '@swole/shared';
import { agoLabel, changeLine, mayHaveOlder, scopeSummary, undoErrorMessage } from './present.ts';

const NOW = Date.parse('2026-12-14T12:00:00.000Z');

test('ago labels step from minutes to days to a date', () => {
  assert.equal(agoLabel(null, NOW), 'never');
  assert.equal(agoLabel('2026-12-14T11:59:30.000Z', NOW), 'just now');
  assert.equal(agoLabel('2026-12-14T11:55:00.000Z', NOW), '5 min ago');
  assert.equal(agoLabel('2026-12-14T09:00:00.000Z', NOW), '3 h ago');
  assert.equal(agoLabel('2026-12-13T09:00:00.000Z', NOW), 'yesterday');
  assert.equal(agoLabel('2026-12-10T12:00:00.000Z', NOW), '4 days ago');
  assert.notEqual(agoLabel('2026-11-01T12:00:00.000Z', NOW), '');
  assert.equal(agoLabel('2026-12-14T12:05:00.000Z', NOW), 'just now', 'a clock a little ahead never shows a negative time');
});

test('scope summary lists write permissions in consent order', () => {
  assert.equal(scopeSummary(['read']), 'Read only');
  assert.match(scopeSummary([], false), /choose what it may do/);
  assert.equal(scopeSummary(['write:routines', 'read', 'write:workouts']), 'Read · log and edit workouts · manage routines');
});

const change = (over: Partial<ChangeSummary> = {}): ChangeSummary => ({
  id: 'c1',
  command: 'create_template',
  agent: 'Claude',
  clientId: 'claude',
  at: '2026-12-14T11:00:00.000Z',
  undoneAt: null,
  undoes: null,
  documents: [{ entity: 'template', id: 't1', action: 'created', name: 'Push day' }],
  ...over,
});

test('a change line names the tool and each document it touched', () => {
  const l = changeLine(change());
  assert.equal(l.title, 'Create a template');
  assert.deepEqual(l.documents, ['Added template Push day']);
  assert.equal(l.canUndo, true);
  assert.deepEqual(changeLine(change({ documents: [{ entity: 'exercise_preference', id: 'cat-x', action: 'changed', name: null }] })).documents, ['Changed exercise settings']);
  assert.equal(changeLine(change({ undoneAt: '2026-12-14T11:30:00.000Z' })).canUndo, false);
  assert.equal(changeLine(change({ undoes: 'c0' })).canUndo, false);
  assert.equal(changeLine(change({ command: 'gone_command' })).title, 'gone_command');
});

test('undo errors read as plain words', () => {
  assert.match(undoErrorMessage('conflict', 'x'), /edited again/);
  assert.match(undoErrorMessage('in_progress', 'x'), /running/);
  assert.equal(undoErrorMessage(undefined, 'Offline'), 'Offline');
  assert.match(undoErrorMessage('internal', 'x'), /try again/);
});

test('older changes are offered only when the recent list may have been cut', () => {
  assert.equal(mayHaveOlder(AGENT_RECENT_CHANGES - 1, null), false);
  assert.equal(mayHaveOlder(AGENT_RECENT_CHANGES, null), true);
  assert.equal(mayHaveOlder(AGENT_RECENT_CHANGES, true), true);
  assert.equal(mayHaveOlder(AGENT_RECENT_CHANGES, false), false);
});
