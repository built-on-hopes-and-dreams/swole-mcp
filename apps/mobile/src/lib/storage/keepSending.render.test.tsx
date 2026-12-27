import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onlineManager } from '@tanstack/react-query';
import { keepSending } from './keepSending';

const settled = () => new Promise<void>((r) => setImmediate(r));

test('an upload queue goes on by itself: after a failure with growing waits, and at once on a new connection', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => onlineManager.setOnline(true));
  let end: ((r: string) => void) | null = null;
  let running: Promise<string> | null = null;
  let runs = 0;
  // One at a time, as the queues are: asked again, it is the run under way.
  const kept = keepSending(() => (running ??= (runs++, new Promise<string>((r) => (end = r))).finally(() => (running = null))));
  const ends = async (r: string) => {
    end!(r);
    await settled();
  };
  assert.equal(runs, 1, 'now');
  await ends('waiting');
  t.mock.timers.tick(4_999);
  assert.equal(runs, 1);
  t.mock.timers.tick(1);
  assert.equal(runs, 2, 'after 5 s');
  await ends('waiting');
  t.mock.timers.tick(5_000);
  assert.equal(runs, 2, 'then a longer wait');
  t.mock.timers.tick(25_000);
  assert.equal(runs, 3);

  // This one is stuck on a connection that goes.
  onlineManager.setOnline(false);
  onlineManager.setOnline(true);
  assert.equal(runs, 3, 'joined, not doubled');
  await ends('waiting');
  assert.equal(runs, 4, 'at once, with no wait');
  await ends('waiting');
  assert.equal(runs, 4, 'and only once');
  t.mock.timers.tick(5_000);
  assert.equal(runs, 5, 'the waits begin anew');
  await ends('done');
  t.mock.timers.tick(3_600_000);
  assert.equal(runs, 5, 'nothing left, nothing planned');

  kept.stop();
  onlineManager.setOnline(false);
  onlineManager.setOnline(true);
  kept.go();
  assert.equal(runs, 5, 'stopped is stopped');
});
