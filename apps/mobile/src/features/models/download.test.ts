import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createModelDownload, type DownloadConditions, type DownloadState, type Downloader } from './download';

const flush = () => new Promise((r) => setTimeout(r, 0));

/** A downloader whose transfers the test drives by hand. */
function fakeDownloader() {
  const disk = new Set<string>();
  const partial = new Map<string, number>();
  const live = new Map<string, { progress: (p: number) => void; finish: () => void; fail: (e: Error) => void }>();
  const d: Downloader = {
    isDownloaded: async (url) => disk.has(url),
    download: (url, { onProgress, signal }) =>
      new Promise<void>((resolve, reject) => {
        onProgress(partial.get(url) ?? 0);
        signal.addEventListener('abort', () => (live.delete(url), reject(new Error('aborted'))));
        live.set(url, {
          progress: (p) => (partial.set(url, p), onProgress(p)),
          finish: () => (disk.add(url), live.delete(url), resolve()),
          fail: (e) => (live.delete(url), reject(e)),
        });
      }),
    remove: async (url) => void (disk.delete(url), partial.delete(url)),
  };
  return { d, disk, partial, live };
}
function fakeConditions(initial: boolean) {
  let ok = initial;
  const fns = new Set<() => void>();
  const c: DownloadConditions = { allowed: async () => ok, subscribe: (fn) => (fns.add(fn), () => fns.delete(fn)) };
  return { c, set: (v: boolean) => ((ok = v), fns.forEach((f) => f())), listeners: fns };
}
const files = [
  { url: 'a.pte', bytes: 900 },
  { url: 'tok.json', bytes: 100 },
];

test('waits for Wi-Fi, then downloads both files with weighted progress', async () => {
  const { d, live } = fakeDownloader();
  const net = fakeConditions(false);
  const m = createModelDownload(files, d, net.c);
  const seen: DownloadState[] = [];
  m.subscribe((s) => seen.push(s));
  m.start();
  await flush();
  assert.equal(m.getState().status, 'waiting');
  net.set(true);
  await flush();
  live.get('a.pte')!.progress(0.5);
  assert.deepEqual(m.getState(), { status: 'downloading', progress: 0.45 });
  live.get('a.pte')!.finish();
  await flush();
  live.get('tok.json')!.finish();
  await flush();
  assert.deepEqual(m.getState(), { status: 'ready' });
  assert.equal(net.listeners.size, 0);
});

test('pauses when Wi-Fi drops and resumes from the partial file', async () => {
  const { d, live, partial } = fakeDownloader();
  const net = fakeConditions(true);
  const m = createModelDownload(files, d, net.c);
  m.start();
  await flush();
  live.get('a.pte')!.progress(0.6);
  net.set(false);
  await flush();
  assert.equal(m.getState().status, 'waiting');
  assert.equal(live.size, 0);
  assert.equal(partial.get('a.pte'), 0.6);
  net.set(true);
  await flush();
  assert.equal(m.getState().status, 'downloading');
  assert.ok(live.has('a.pte'));
});

test('two changes at once start one download', async () => {
  const { d, live } = fakeDownloader();
  const net = fakeConditions(true);
  const m = createModelDownload(files, d, net.c);
  m.start();
  net.set(true);
  net.set(true);
  await flush();
  assert.equal(live.size, 1);
});

test('a failure stops until started again; remove deletes the files', async () => {
  const { d, live, disk } = fakeDownloader();
  const net = fakeConditions(true);
  const m = createModelDownload(files, d, net.c);
  m.start();
  await flush();
  live.get('a.pte')!.fail(new Error('disk full'));
  await flush();
  assert.equal(m.getState().status, 'failed');
  m.start();
  await flush();
  live.get('a.pte')!.finish();
  await flush();
  live.get('tok.json')!.finish();
  await flush();
  assert.equal(m.getState().status, 'ready');
  await m.remove();
  assert.equal(disk.size, 0);
  assert.equal(m.getState().status, 'absent');
});

test('refresh finds files already on disk', async () => {
  const { d, disk } = fakeDownloader();
  disk.add('a.pte');
  disk.add('tok.json');
  const m = createModelDownload(files, d, fakeConditions(false).c);
  await m.refresh();
  assert.equal(m.getState().status, 'ready');
});

test('removing mid-download stops it and leaves nothing', async () => {
  const { d, live, partial } = fakeDownloader();
  const net = fakeConditions(true);
  const m = createModelDownload(files, d, net.c);
  m.start();
  await flush();
  live.get('a.pte')!.progress(0.3);
  await m.remove();
  await flush();
  assert.equal(m.getState().status, 'absent');
  assert.equal(partial.size, 0);
  assert.equal(net.listeners.size, 0);
});

test('Wi-Fi back while a pause is settling: the download starts again', async () => {
  const { d, live } = fakeDownloader();
  const net = fakeConditions(true);
  const m = createModelDownload(files, d, net.c);
  m.start();
  await flush();
  assert.ok(live.has('a.pte'));
  // Drop and return before the aborted transfer settles.
  net.set(false);
  net.set(true);
  await flush();
  await flush();
  assert.equal(m.getState().status, 'downloading');
  assert.ok(live.has('a.pte'), 'a new transfer is running');
});

test('a failing Wi-Fi check counts as not now, and a later change resumes', async () => {
  const { d, live } = fakeDownloader();
  let broken = true;
  const fns = new Set<() => void>();
  const c: DownloadConditions = {
    allowed: async () => {
      if (broken) throw new Error('network state unavailable');
      return true;
    },
    subscribe: (fn) => (fns.add(fn), () => fns.delete(fn)),
  };
  const m = createModelDownload(files, d, c);
  m.start();
  await flush();
  assert.equal(m.getState().status, 'waiting');
  broken = false;
  fns.forEach((f) => f());
  await flush();
  assert.equal(m.getState().status, 'downloading');
  assert.ok(live.has('a.pte'));
});

test('remove during a download is not overwritten by the old transfer', async () => {
  const { d } = fakeDownloader();
  const net = fakeConditions(true);
  const m = createModelDownload(files, d, net.c);
  m.start();
  await flush();
  await m.remove();
  await flush();
  assert.deepEqual(m.getState(), { status: 'absent' });
});

test('Wi-Fi drops and returns while the first check is still pending: the download starts', async () => {
  const { d, live } = fakeDownloader();
  let ok = true;
  const pending: ((v: boolean) => void)[] = [];
  const fns = new Set<() => void>();
  // The first check hangs until the test lets it answer; later checks answer at once.
  let first = true;
  const c: DownloadConditions = {
    allowed: () => {
      if (first) {
        first = false;
        return new Promise<boolean>((r) => pending.push(r));
      }
      return Promise.resolve(ok);
    },
    subscribe: (fn) => (fns.add(fn), () => fns.delete(fn)),
  };
  const m = createModelDownload(files, d, c);
  m.start();
  ok = false;
  fns.forEach((f) => f());
  await flush();
  ok = true;
  fns.forEach((f) => f());
  await flush();
  pending[0]!(true);
  await flush();
  await flush();
  assert.equal(m.getState().status, 'downloading');
  assert.ok(live.has('a.pte'));
});

test('Wi-Fi comes on while a slow first check is still answering "no": the download starts', async () => {
  const { d, live } = fakeDownloader();
  let ok = false;
  const pending: ((v: boolean) => void)[] = [];
  const fns = new Set<() => void>();
  let first = true;
  const c: DownloadConditions = {
    allowed: () => {
      if (first) {
        first = false;
        return new Promise<boolean>((r) => pending.push(r));
      }
      return Promise.resolve(ok);
    },
    subscribe: (fn) => (fns.add(fn), () => fns.delete(fn)),
  };
  const m = createModelDownload(files, d, c);
  m.start();
  ok = true;
  fns.forEach((f) => f());
  await flush();
  pending[0]!(false);
  await flush();
  await flush();
  assert.equal(m.getState().status, 'downloading');
  assert.ok(live.has('a.pte'));
});

test('with no change, a "no" is checked once, not again and again', async () => {
  const { d } = fakeDownloader();
  let calls = 0;
  const c: DownloadConditions = { allowed: async () => (calls++, false), subscribe: () => () => {} };
  const m = createModelDownload(files, d, c);
  m.start();
  for (let i = 0; i < 5; i++) await flush();
  assert.equal(calls, 1);
  assert.equal(m.getState().status, 'waiting');
});

test('remove deletes the files only once the stopped transfer has settled', async () => {
  const net = fakeConditions(true);
  const removed: string[] = [];
  let settle!: () => void;
  const d: Downloader = {
    isDownloaded: async () => false,
    // Like the real one, the abort takes a moment to let go of the partial file.
    download: (_url, { signal }) => new Promise<void>((_, reject) => signal.addEventListener('abort', () => (settle = () => reject(new Error('aborted'))))),
    remove: async (url) => void removed.push(url),
  };
  const m = createModelDownload(files, d, net.c);
  m.start();
  await flush();
  const removing = m.remove();
  await flush();
  assert.deepEqual(removed, []);
  settle();
  await removing;
  assert.deepEqual(removed, ['a.pte', 'tok.json']);
  assert.equal(m.getState().status, 'absent');
});
