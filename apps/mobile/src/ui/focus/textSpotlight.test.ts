import { test } from 'node:test';
import assert from 'node:assert/strict';
import { textSpotlight } from './textSpotlight';

test('focus lights a field; its blur clears it', () => {
  let calls = 0;
  const off = textSpotlight.subscribe(() => calls++);
  textSpotlight.focus('note:a');
  assert.equal(textSpotlight.group(), 'note:a');
  textSpotlight.blur('note:a');
  assert.equal(textSpotlight.group(), null);
  assert.equal(calls, 2);
  off();
});

test('a late blur of the old field never clears the new one', () => {
  textSpotlight.focus('note:a');
  textSpotlight.focus('workout-title');
  textSpotlight.blur('note:a');
  assert.equal(textSpotlight.group(), 'workout-title');
  textSpotlight.blur('workout-title');
  assert.equal(textSpotlight.group(), null);
});
