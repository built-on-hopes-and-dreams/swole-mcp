import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveTopic } from '@swole/shared';
import { createLive, type Foreground, type LiveStatus, type LiveTransport } from './live';

function fakes(active = true) {
  const opened: { topic: string; events: readonly string[]; closed: boolean; message: (e: string, p: unknown) => void; status: (s: LiveStatus) => void }[] = [];
  const transport: LiveTransport = {
    open(topic, events, on) {
      const ch = { topic, events, closed: false, ...on };
      opened.push(ch);
      return () => {
        ch.closed = true;
      };
    },
  };
  let state = active;
  const subs = new Set<(a: boolean) => void>();
  const foreground: Foreground = {
    active: () => state,
    subscribe: (fn) => {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
  const set = (a: boolean) => {
    state = a;
    subs.forEach((fn) => fn(a));
  };
  return { transport, foreground, opened, set };
}

test('live: opens the user topic in front, closes behind, reopens on return', () => {
  const f = fakes(true);
  const live = createLive('u1', f);
  const stop = live.start();
  assert.equal(f.opened.length, 1);
  assert.equal(f.opened[0]!.topic, liveTopic('u1'));
  assert.ok(f.opened[0]!.events.includes('sync'));
  f.set(false);
  assert.equal(f.opened[0]!.closed, true);
  f.set(true);
  assert.equal(f.opened.length, 2);
  stop();
  assert.equal(f.opened[1]!.closed, true);
  f.set(false);
  f.set(true);
  assert.equal(f.opened.length, 2, 'nothing opens after stop');
});

test('live: starts closed when the app is behind', () => {
  const f = fakes(false);
  createLive('u1', f).start();
  assert.equal(f.opened.length, 0);
});

test('live: a valid signal reaches its listeners; a malformed or unknown one does not', () => {
  const f = fakes(true);
  const live = createLive('u1', f);
  const got: number[] = [];
  const off = live.on('sync', (p) => got.push(p.seq));
  live.start();
  const ch = f.opened[0]!;
  ch.message('sync', { seq: 7, clientId: null });
  ch.message('sync', { seq: -1 });
  ch.message('sync', 'junk');
  ch.message('nope', { seq: 8 });
  assert.deepEqual(got, [7]);
  off();
  ch.message('sync', { seq: 9, clientId: null });
  assert.deepEqual(got, [7]);
});

test('live: catches up on coming to the front and on every join', () => {
  const f = fakes(true);
  const live = createLive('u1', f);
  let n = 0;
  live.onCatchUp(() => n++);
  live.start();
  assert.equal(n, 0, 'the first pull is the sync engine start; the join catches up');
  f.opened[0]!.status('joined');
  assert.equal(n, 1);
  f.opened[0]!.status('failed');
  f.opened[0]!.status('joined'); // rejoined after a dropped connection
  assert.equal(n, 2);
  f.set(false);
  f.opened[0]!.status('joined'); // late status from a closed channel
  assert.equal(n, 2);
  f.set(true);
  assert.equal(n, 3);
});
