import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepLoaded, type LoadSource } from './keepLoaded';

const flush = () => new Promise((r) => setTimeout(r, 0));

function files(initial: boolean) {
  let ready = initial;
  const fns = new Set<() => void>();
  const source: LoadSource = { isReady: () => ready, subscribe: (fn) => (fns.add(fn), () => fns.delete(fn)) };
  return { source, set: (v: boolean) => ((ready = v), fns.forEach((f) => f())) };
}

/** Loads the test resolves by hand; counts what is in memory. */
function loader() {
  const pending: { resolve: () => void; reject: (e: Error) => void }[] = [];
  let live = 0;
  let made = 0;
  const load = () =>
    new Promise<{ id: number; dispose: () => void }>((resolve, reject) => {
      pending.push({
        resolve: () => {
          live += 1;
          const id = ++made;
          resolve({ id, dispose: () => void (live -= 1) });
        },
        reject,
      });
    });
  return { load, pending, live: () => live };
}

test('loads only once something wants it and the files are ready, and stays after release', async () => {
  const f = files(true);
  const l = loader();
  const m = keepLoaded(f.source, l.load, () => {});
  await flush();
  assert.equal(l.pending.length, 0);
  const release = m.want();
  m.want();
  await flush();
  assert.equal(l.pending.length, 1);
  l.pending[0]!.resolve();
  await flush();
  assert.equal(m.get()?.id, 1);
  release();
  assert.equal(m.get()?.id, 1);
});

test('removing the files frees the model even with no screen open', async () => {
  const f = files(true);
  const l = loader();
  const m = keepLoaded(f.source, l.load, () => {});
  m.want()();
  await flush();
  l.pending[0]!.resolve();
  await flush();
  assert.equal(l.live(), 1);
  let told = 0;
  m.subscribe(() => told++);
  f.set(false);
  assert.equal(m.get(), null);
  assert.equal(l.live(), 0);
  assert.equal(told, 1);
});

test('a load that finishes after the files went is freed at once', async () => {
  const f = files(true);
  const l = loader();
  const m = keepLoaded(f.source, l.load, () => {});
  m.want();
  await flush();
  f.set(false);
  l.pending[0]!.resolve();
  await flush();
  assert.equal(m.get(), null);
  assert.equal(l.live(), 0);
});

test('downloaded again while an old load runs: the new load waits, never two in memory', async () => {
  const f = files(true);
  const l = loader();
  const m = keepLoaded(f.source, l.load, () => {});
  m.want();
  await flush();
  f.set(false);
  f.set(true);
  await flush();
  assert.equal(l.pending.length, 1, 'the second load waits for the first');
  l.pending[0]!.resolve();
  await flush();
  assert.equal(l.live(), 0);
  assert.equal(l.pending.length, 2);
  l.pending[1]!.resolve();
  await flush();
  assert.equal(m.get()?.id, 2);
  assert.equal(l.live(), 1);
});

test('a failed load is reported once and tried again only after the files change', async () => {
  const f = files(true);
  const l = loader();
  const errors: unknown[] = [];
  const m = keepLoaded(f.source, l.load, (e) => errors.push(e));
  m.want();
  await flush();
  l.pending[0]!.reject(new Error('bad file'));
  await flush();
  assert.equal(errors.length, 1);
  m.want();
  await flush();
  assert.equal(l.pending.length, 1, 'no retry on the same files');
  f.set(false);
  f.set(true);
  await flush();
  assert.equal(l.pending.length, 2);
  l.pending[1]!.resolve();
  await flush();
  assert.equal(m.get()?.id, 1);
});

test('retry loads the same files again after a failure', async () => {
  const f = files(true);
  const l = loader();
  const m = keepLoaded(f.source, l.load, () => {});
  m.want();
  await flush();
  m.retry();
  await flush();
  assert.equal(l.pending.length, 1, 'nothing to retry before a failure');
  l.pending[0]!.reject(new Error('out of memory'));
  await flush();
  m.retry();
  await flush();
  assert.equal(l.pending.length, 2);
  l.pending[1]!.resolve();
  await flush();
  assert.equal(m.get()?.id, 1);
});
