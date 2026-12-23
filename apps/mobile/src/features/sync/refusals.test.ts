// A change the server refused is told on whatever screen is open, in words meant for the user.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CommandError } from '@swole/shared';
import type { RejectedChange } from '../../data/engine';
import { createNotices } from '../../ui/notice/notices';
import { postRefusals, saveFailure } from './refusals';

const refused = (command: string, error: RejectedChange['error']['error'] = 'invalid'): RejectedChange => ({
  changeId: `c-${command}`,
  command,
  input: {},
  error: { error, message: 'You must be 13 or older.', detail: {} },
  at: '2026-12-23T15:19:52.000Z',
});

test('one notice says what did not save and why, and a tap opens the list; a photo tells of itself', () => {
  let tell!: (r: readonly RejectedChange[]) => void;
  let stopped = false;
  const engine = { onRefused: (fn: typeof tell) => ((tell = fn), () => void (stopped = true)) };
  const queue = createNotices();
  const said: string[] = [];
  let opened = 0;
  const stop = postRefusals(engine, queue, (s) => said.push(s), () => opened++);
  tell([refused('update_profile')]);
  const [one] = queue.getState().queue;
  assert.equal(one!.title, "A change didn't save");
  assert.equal(one!.body, "Change your profile: You must be 13 or older. Tap to see it.");
  one!.onPress!();
  assert.equal(opened, 1);
  tell([refused('log_weight'), refused('update_profile')]);
  assert.equal(queue.getState().queue.at(-1)!.title, "2 changes didn't save");
  tell([refused('record_body_photo')]);
  assert.equal(queue.getState().queue.length, 2);
  assert.equal(said.length, 2, 'read out for screen readers');
  stop();
  assert.ok(stopped);
});

test('a save that waited for the server says why it failed', () => {
  assert.equal(saveFailure(new CommandError('invalid', 'Finish every step first: sex')), 'Finish every step first: sex');
  assert.match(saveFailure(new CommandError('internal', 'retry with the same idempotencyKey')), /Something went wrong in Swole/);
  assert.equal(saveFailure(new Error('offline')), 'offline');
});
