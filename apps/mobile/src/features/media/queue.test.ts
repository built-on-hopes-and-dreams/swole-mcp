// A workout's photos and videos on the phone (ADR 0088), against a fake Supabase TUS endpoint: shown at
// once and offline, nothing done while a workout runs, sent afterwards, an upload cut off resumes, an app
// that closed goes on, one the phone can't make waits for Try again, and a deleted one leaves nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { WORKOUT_MEDIA_BUCKET } from '@swole/shared';
import { lifestyleEngine, OWNER } from '../../../test/lifestyle-kit';
import { TUS_CHUNK_BYTES, type Http } from '../../lib/storage/tus';
import { GONE_KEEP_MS, createMediaQueue, cutOf, letGo, mediaFile, sizeWithin } from './queue';

function storage() {
  const uploads = new Map<string, { length: number; got: number; object: string }>();
  const objects = new Map<string, number>();
  let n = 0;
  const net = { up: true, cutAfter: Infinity, patches: 0 };
  const http: Http = async (method, url, headers, body) => {
    if (!net.up) throw new Error('offline');
    const res = (status: number, h: Record<string, string> = {}) => ({ status, header: (k: string) => h[k.toLowerCase()] ?? null, text: async () => '' });
    assert.equal(headers.authorization, 'Bearer jwt');
    if (method === 'POST') {
      const meta = Object.fromEntries(headers['upload-metadata']!.split(',').map((kv) => kv.split(' ')).map(([k, v]) => [k, atob(v!)]));
      assert.equal(meta.bucketName, WORKOUT_MEDIA_BUCKET);
      const loc = `https://store/u${++n}`;
      uploads.set(loc, { length: Number(headers['upload-length']), got: 0, object: meta.objectName! });
      return res(201, { location: loc });
    }
    const u = uploads.get(url);
    if (method === 'HEAD') return u ? res(200, { 'upload-offset': String(u.got) }) : res(404);
    if (method === 'PATCH') {
      assert.equal(Number(headers['upload-offset']), u!.got);
      if (++net.patches > net.cutAfter) throw new Error('connection reset');
      u!.got += body!.length;
      if (u!.got === u!.length) objects.set(u!.object, u!.length);
      return res(204, { 'upload-offset': String(u!.got) });
    }
    uploads.delete(url);
    objects.delete(url.split(`/object/${WORKOUT_MEDIA_BUCKET}/`)[1] ?? '');
    return res(204);
  };
  return { http, uploads, objects, net };
}

async function setup() {
  const { engine } = lifestyleEngine();
  const store = storage();
  const files = new Map<string, number>();
  const released: string[] = [];
  const state = { busy: false, shrinks: 0, breaks: false, refused: '', answered: true, during: async (): Promise<boolean | void> => {}, now: Date.parse('2026-12-27T10:00:00Z') };
  const make = () =>
    createMediaQueue({
      owner: OWNER,
      storageUrl: 'https://store',
      token: async () => 'jwt',
      http: store.http,
      files: {
        size: (f) => files.get(f) ?? null,
        read: async (f, at, len) => new Uint8Array(Math.min(len, files.get(f)! - at)),
        remove: (f) => void files.delete(f),
        waiting: () => [...files.keys()].filter((f) => !released.includes(f)),
        release: (f) => void released.push(f),
      },
      shrink: async (from, to) => {
        assert.ok(files.has(from), 'the original is there');
        state.shrinks++;
        if (state.breaks) throw new Error('ERR_VIDEO');
        const stopped = await state.during();
        if (stopped) return 'stopped';
        files.set(to, TUS_CHUNK_BYTES * 2 + 10);
        return 'made';
      },
      drafts: engine.drafts,
      row: (id) => engine.aggregates('workout_media', { id })[0]?.value ?? null,
      refused: (id) => state.refused === id,
      answered: () => state.answered,
      run: (name, input) => engine.run(name, input),
      busy: () => state.busy,
      now: () => state.now,
    });
  await engine.run('start_workout', { name: 'Push' });
  const w = String(engine.read('workouts')[0]!.id);
  const add = async (q: ReturnType<typeof make>, kind: 'photo' | 'video') => {
    const id = randomUUID();
    files.set(mediaFile(id, 'thumb'), 20_000);
    if (kind === 'photo') files.set(mediaFile(id, 'photo'), 300_000);
    else files.set(mediaFile(id, 'original'), 90_000_000);
    q.add(id, { kind, cut: kind === 'video' ? { startMs: 0, endMs: 12_000 } : null });
    await engine.run('add_workout_media', { mediaId: id, workoutId: w, kind, width: 1200, height: 1600, ...(kind === 'video' ? { durationMs: 12_000 } : {}) });
    q.added(id);
    return id;
  };
  const uploadedAt = (id: string) => engine.read('workout_media', { id })[0]?.uploaded_at ?? null;
  return { engine, store, files, released, state, make, w, add, uploadedAt };
}

test('nothing is made or sent while a workout runs; after it, the video is made small, both files go up, then the row says so', async () => {
  const s = await setup();
  const q = s.make();
  s.state.busy = true;
  const video = await s.add(q, 'video');
  const photo = await s.add(q, 'photo');
  assert.equal(s.engine.read('workout_media').length, 2, 'shown at once');
  assert.equal(await q.run(), 'held');
  assert.equal(s.state.shrinks, 0);
  assert.equal(s.store.uploads.size, 0);
  s.state.busy = false;
  assert.equal(await q.run(), 'done');
  assert.deepEqual([...s.store.objects.keys()].sort(), [`${OWNER}/${video}.mp4`, `${OWNER}/${video}-thumb.jpg`, `${OWNER}/${photo}.jpg`, `${OWNER}/${photo}-thumb.jpg`].sort());
  assert.ok(s.uploadedAt(video) && s.uploadedAt(photo));
  assert.deepEqual(q.jobs(), {});
  assert.ok(!s.files.has(mediaFile(video, 'original')), 'the large original is gone');
  assert.deepEqual(s.released.sort(), [video, video, photo, photo].map((id, i) => mediaFile(id, i % 2 ? 'thumb' : id === video ? 'video' : 'photo')).sort());
});

test('an upload cut off goes on from where it got to, by a new start of the app, without making the video again', async () => {
  const s = await setup();
  const video = await s.add(s.make(), 'video');
  s.store.net.cutAfter = 2; // the thumb, then the first piece
  assert.equal(await s.make().run(), 'waiting');
  assert.equal(s.uploadedAt(video), null);
  const got = [...s.store.uploads.values()].find((u) => u.object.endsWith('.mp4'))!.got;
  assert.equal(got, TUS_CHUNK_BYTES);
  s.store.net.cutAfter = Infinity;
  assert.equal(await s.make().run(), 'done');
  assert.equal(s.state.shrinks, 1);
  assert.equal(s.store.uploads.size, 2, 'no second upload');
  assert.ok(s.uploadedAt(video));
});

test('offline it waits with everything kept; a workout that starts mid-upload holds it', async () => {
  const s = await setup();
  const q = s.make();
  const id = await s.add(q, 'video');
  s.store.net.up = false;
  assert.equal(await q.run(), 'waiting');
  assert.ok(s.files.has(mediaFile(id, 'video')));
  s.store.net.up = true;
  let asked = 0;
  const busy = Object.getOwnPropertyDescriptor(s.state, 'busy')!;
  Object.defineProperty(s.state, 'busy', { configurable: true, get: () => ++asked > 4 });
  assert.equal(await q.run(), 'held');
  Object.defineProperty(s.state, 'busy', { ...busy, value: false });
  assert.equal(await q.run(), 'done');
  assert.ok(s.uploadedAt(id));
});

test('a video the phone can’t read waits for Try again and holds up no other', async () => {
  const s = await setup();
  const q = s.make();
  s.state.breaks = true;
  const bad = await s.add(q, 'video');
  const good = await s.add(q, 'photo');
  assert.equal(await q.run(), 'done');
  assert.equal(q.jobs()[bad]!.failed, true);
  assert.ok(s.files.has(mediaFile(bad, 'original')));
  assert.ok(s.uploadedAt(good));
  await q.run();
  assert.equal(s.state.shrinks, 1, 'not tried by itself');
  s.state.breaks = false;
  q.retry(bad);
  await q.run();
  assert.ok(s.uploadedAt(bad));
});

test('deleting one mid-way leaves no file, job or object; one whose workout went is kept as long as the bucket keeps its files', async () => {
  const s = await setup();
  const q = s.make();
  const id = await s.add(q, 'video');
  s.store.net.cutAfter = 2;
  await q.run();
  s.store.net.cutAfter = Infinity;
  await s.engine.run('delete_workout_media', { mediaId: id });
  await q.drop(id, 'video');
  assert.equal(s.files.size, 0);
  assert.equal(s.store.uploads.size, 0);
  assert.equal(s.store.objects.size, 0);

  const other = await s.add(q, 'photo');
  await s.engine.run('discard_workout', { workoutId: s.w });
  assert.equal(await q.run(), 'done');
  assert.ok(s.files.has(mediaFile(other, 'photo')));
  s.state.now += GONE_KEEP_MS + 1;
  await q.run();
  assert.equal(s.files.size, 0);
  assert.deepEqual(q.jobs(), {});
});

test('one added, or tried again, while another is being made goes up in the same run', async () => {
  const s = await setup();
  const q = s.make();
  const first = await s.add(q, 'video');
  let second = '';
  s.state.during = async () => {
    if (second) return;
    second = await s.add(q, 'photo');
    void q.run();
  };
  assert.equal(await q.run(), 'done');
  assert.ok(s.uploadedAt(first) && s.uploadedAt(second));
});

test('a discarded workout’s files go at once, and those of a refused one when it is let go', async () => {
  const s = await setup();
  const q = s.make();
  s.state.busy = true;
  const id = await s.add(q, 'video');
  letGo(s.engine.drafts, [id, randomUUID()]);
  await s.engine.run('discard_workout', { workoutId: s.w });
  s.state.busy = false;
  s.state.answered = false;
  assert.equal(await q.run(), 'waiting', 'the server may still refuse the discard');
  assert.ok(s.files.has(mediaFile(id, 'original')));
  s.state.answered = true;
  assert.equal(await q.run(), 'done');
  assert.equal(s.files.size, 0);
  assert.deepEqual(q.jobs(), {});

  const no = randomUUID();
  s.files.set(mediaFile(no, 'photo'), 5);
  q.add(no, { kind: 'photo', cut: null });
  q.added(no);
  s.state.refused = no;
  await q.run();
  assert.equal(s.files.size, 1);
  s.state.refused = '';
  await q.run();
  assert.equal(s.files.size, 0);
});

test('a discard that did not go through, and a refused one accepted later, leave nothing noted, also while a workout runs', async () => {
  const s = await setup();
  const q = s.make();
  s.state.busy = true;
  const id = await s.add(q, 'photo');
  letGo(s.engine.drafts, [id]);
  assert.equal(await q.run(), 'held');
  assert.equal(q.jobs()[id]!.letGo, false);
  s.state.busy = false;
  await q.run();
  assert.ok(s.uploadedAt(id));
});

test('a video stopped for a workout is made afterwards; one deleted while it was being made leaves no file', async () => {
  const s = await setup();
  const q = s.make();
  const id = await s.add(q, 'video');
  s.state.during = async () => (s.state.busy = true);
  assert.equal(await q.run(), 'held');
  assert.equal(q.jobs()[id]!.failed, false);
  s.state.busy = false;
  s.state.during = async () => true;
  assert.equal(await q.run(), 'waiting', 'another is still being made');
  s.state.during = async () => {
    await s.engine.run('delete_workout_media', { mediaId: id });
    await q.drop(id, 'video');
  };
  assert.equal(await q.run(), 'done');
  assert.equal(s.files.size, 0);
  assert.equal(s.store.uploads.size, 0);
});

test('a start of the app removes what never became a photo or video, and nothing else', async () => {
  const s = await setup();
  const q = s.make();
  const kept = await s.add(q, 'photo');
  const cutOff = randomUUID();
  s.files.set(mediaFile(cutOff, 'original'), 5);
  q.add(cutOff, { kind: 'video', cut: { startMs: 0, endMs: 1 } });
  s.files.set(mediaFile(randomUUID(), 'thumb'), 5);
  s.files.set(`${mediaFile(kept, 'video')}.part`, 5);
  const late = randomUUID();
  s.files.set(mediaFile(late, 'photo'), 5);
  q.add(late, { kind: 'photo', cut: null });
  await s.engine.run('add_workout_media', { mediaId: late, workoutId: s.w, kind: 'photo', width: 10, height: 10 });
  s.make().sweep();
  assert.deepEqual([...s.files.keys()].sort(), [mediaFile(kept, 'photo'), mediaFile(kept, 'thumb'), mediaFile(late, 'photo')].sort());
  assert.deepEqual(Object.keys(q.jobs()).sort(), [kept, late].sort());
  assert.equal(q.jobs()[late]!.added, true);
});

test('a video keeps at most a minute, from where it was cut; sizes come down to the limit and never up', () => {
  assert.deepEqual(cutOf(12_345), { startMs: 0, endMs: 12_345 });
  assert.deepEqual(cutOf(60_600), { startMs: 0, endMs: 60_600 });
  assert.deepEqual(cutOf(95_000, 20_000), { startMs: 20_000, endMs: 80_000 });
  assert.deepEqual(cutOf(95_000, 90_000), { startMs: 35_000, endMs: 95_000 });
  assert.deepEqual(sizeWithin(2160, 3840, { short: 720 }), { width: 720, height: 1280 });
  assert.deepEqual(sizeWithin(480, 640, { short: 720 }), { width: 480, height: 640 });
  assert.deepEqual(sizeWithin(4000, 3000, { long: 1600 }), { width: 1600, height: 1200 });
});
