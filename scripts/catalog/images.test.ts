import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import type { CatalogSourceRow } from '@swole/shared';
import { mirror, namesIn, wantedImages } from './images.ts';

const row = (id: string, imageUrl: string | null) => ({ id, imageUrl }) as CatalogSourceRow;
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

test('each catalogue photo gets one bucket path; exercises without one are skipped', () => {
  const wanted = wantedImages([row('cat-squat', 'https://x.test/a/0.jpg?v=2'), row('cat-plank', null), row('cat-row', 'https://x.test/b/1.PNG')]);
  assert.deepEqual([...wanted], [
    ['cat-squat.jpg', 'https://x.test/a/0.jpg?v=2'],
    ['cat-row.png', 'https://x.test/b/1.PNG'],
  ]);
});

test('a name counts as present wherever the listing prints it, but not inside a longer name', () => {
  const listing = 'exercise-images/cat-squat.jpg\n  "cat-row.png"  cat-row.png.bak\ncat-squat-wide.jpg';
  assert.deepEqual([...namesIn(listing, ['cat-squat.jpg', 'cat-row.png', 'cat-squat-wide.jpg', 'cat-lunge.jpg'])].sort(), [
    'cat-row.png',
    'cat-squat-wide.jpg',
    'cat-squat.jpg',
  ]);
  assert.equal(namesIn('cat-lunge.jpg.tmp', ['cat-lunge.jpg']).size, 0);
});

test('only missing photos are copied, a failed download is reported, and the bucket is checked after', async () => {
  const bucket = new Set(['cat-squat.jpg']);
  const uploads: string[] = [];
  globalThis.fetch = (async (url: string) =>
    url.includes('broken') ? new Response('', { status: 404 }) : new Response(new Uint8Array([1, 2, 3]))) as typeof fetch;
  const rows = [row('cat-squat', 'https://x.test/s.jpg'), row('cat-row', 'https://x.test/r.jpg'), row('cat-lunge', 'https://x.test/broken.jpg')];
  const result = await mirror(
    {
      list: async () => [...bucket].join('\n'),
      upload: async (name, bytes) => {
        assert.equal(bytes.length, 3);
        uploads.push(name);
        bucket.add(name);
      },
    },
    rows,
    () => {},
  );
  assert.deepEqual(uploads, ['cat-row.jpg']);
  assert.equal(result.uploaded, 1);
  assert.deepEqual(result.failed, [], 'a dead source is not a failed copy: re-running would not fix it');
  assert.equal(result.unavailable.length, 1);
  assert.match(result.unavailable[0]!, /^cat-lunge\.jpg: .*HTTP 404/);
});

test('an upload that never shows up in the bucket is a failure', async () => {
  globalThis.fetch = (async () => new Response(new Uint8Array([1]))) as typeof fetch;
  const result = await mirror({ list: async () => '', upload: async () => {} }, [row('cat-row', 'https://x.test/r.jpg')], () => {});
  assert.deepEqual(result.failed, ['cat-row.jpg: not in the bucket after upload']);
});

test('an empty or oversized download is refused rather than uploaded', async () => {
  const uploads: string[] = [];
  globalThis.fetch = (async (url: string) =>
    new Response(url.includes('big') ? new Uint8Array(2 * 1024 * 1024 + 1) : new Uint8Array(0))) as typeof fetch;
  const result = await mirror(
    { list: async () => '', upload: async (n) => void uploads.push(n) },
    [row('cat-a', 'https://x.test/big.jpg'), row('cat-b', 'https://x.test/empty.jpg')],
    () => {},
  );
  assert.deepEqual(uploads, []);
  assert.equal(result.unavailable.length, 2);
});

test('an upload the bucket refuses is a failed copy, and a source error that is not a gone photo is tried again', async () => {
  const calls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    calls.push(url);
    return url.includes('busy') && calls.filter((c) => c === url).length === 1 ? new Response('', { status: 503 }) : new Response(new Uint8Array([1]));
  }) as typeof fetch;
  const bucket: string[] = [];
  const result = await mirror(
    {
      list: async () => bucket.join('\n'),
      upload: async (n) => {
        if (n === 'cat-a.jpg') throw new Error('HTTP 403');
        bucket.push(n);
      },
    },
    [row('cat-a', 'https://x.test/a.jpg'), row('cat-b', 'https://x.test/busy.jpg')],
    () => {},
  );
  assert.deepEqual(result.failed, ['cat-a.jpg: HTTP 403']);
  assert.deepEqual(result.unavailable, []);
  assert.equal(calls.filter((c) => c.includes('busy')).length, 2, 'a 503 is tried again');
});

test('a source that is rate limited or down is a failed copy (re-runnable), not a dead photo', async () => {
  globalThis.fetch = (async (url: string) => (url.includes('limit') ? new Response('', { status: 429 }) : Promise.reject(new Error('socket hang up')))) as typeof fetch;
  const result = await mirror({ list: async () => '', upload: async () => {} }, [row('cat-a', 'https://x.test/limit.jpg'), row('cat-b', 'https://x.test/down.jpg')], () => {});
  assert.deepEqual(result.unavailable, []);
  assert.equal(result.failed.length, 2);
  assert.match(result.failed.find((f) => f.startsWith('cat-a'))!, /HTTP 429/);
  assert.match(result.failed.find((f) => f.startsWith('cat-b'))!, /socket hang up/);
});
