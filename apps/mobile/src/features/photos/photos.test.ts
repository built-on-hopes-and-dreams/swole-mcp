// Progress photos on the phone (lifestyle B-4, 2.4, O-6 (b)): the seal round trip and what breaks it,
// the key's id, the recovery phrase, metadata stripping, keeping a photo (only sealed bytes reach a
// file), and the upload queue against a fake Supabase TUS endpoint: no plain byte ever leaves, the
// photo is recorded only after its upload, an interrupted upload resumes from its offset, a photo
// deleted before it finished takes its upload and object with it, and a signed-out phone waits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lifestyleEngine, OWNER } from '../../../test/lifestyle-kit';
import { keyIdOf, newPhotoKey, openPhoto, photoAad, sealPhoto } from './crypto';
import { hasMetadata, headerMarkers, NotAJpeg, stripJpegMetadata } from './jpeg';
import { keyOfPhrase, phraseOf } from './phrase';
import { TUS_CHUNK_BYTES, type Http } from '../../lib/storage/tus';
import { createPhotoQueue, QUEUE_DRAFT, type PhotoFiles, type UploadItem } from './queue';
import { createPhotoDeletes, heldPhotoIds } from './deletes';
import { createPhotoLock } from './lock';
import { keepPhoto, photoKeyStep, readPhoto, sweepPhotoFiles } from './store';
import { WORDS } from './wordlist';

const seg = (marker: number, payload: number[]) => [0xff, marker, ((payload.length + 2) >> 8) & 0xff, (payload.length + 2) & 0xff, ...payload];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

/** A small JPEG stream: JFIF, an EXIF block with a GPS tag, a comment, tables, a frame, a scan and its data. */
function fakeJpeg(): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8,
    ...seg(0xe0, ascii('JFIF\0\x01\x01')),
    ...seg(0xe1, ascii('Exif\0\0GPSLatitude 12.97N GPSLongitude 77.59E Pixel 9')),
    ...seg(0xfe, ascii('taken at home')),
    ...seg(0xdb, [0, ...Array(64).fill(1)]),
    ...seg(0xc0, [8, 0, 2, 0, 2, 1, 1, 0x11, 0]),
    ...seg(0xc4, [0, ...Array(16).fill(0), 0]),
    ...seg(0xda, [1, 1, 0, 0, 63, 0]),
    0x12, 0x34, 0x56, 0x78, 0x9a,
    0xff, 0xd9,
  ]);
}

const contains = (hay: Uint8Array, needle: Uint8Array) => {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
};

test('a sealed photo opens with its key and path, and with nothing else', () => {
  const key = newPhotoKey();
  const aad = photoAad(OWNER, 'p1');
  const plain = fakeJpeg();
  const sealed = sealPhoto(key, aad, plain);
  assert.deepEqual(openPhoto(key, aad, sealed), plain);
  assert.equal(sealed.length, plain.length + 1 + 12 + 16, 'version, nonce, ciphertext, tag');
  assert.ok(!contains(sealed, plain.subarray(0, 8)), 'no plain bytes in the sealed form');
  assert.notDeepEqual(sealPhoto(key, aad, plain), sealed, 'a fresh nonce each time');
  assert.throws(() => openPhoto(newPhotoKey(), aad, sealed), 'another key');
  assert.throws(() => openPhoto(key, photoAad(OWNER, 'p2'), sealed), 'another photo’s path');
  const flipped = sealed.slice();
  flipped[20] = flipped[20]! ^ 1;
  assert.throws(() => openPhoto(key, aad, flipped), 'one changed byte');
});

test('the key id names a key without revealing it: stable, 16 hex, different per key', () => {
  const key = newPhotoKey();
  assert.match(keyIdOf(key), /^[0-9a-f]{16}$/);
  assert.equal(keyIdOf(key), keyIdOf(key.slice()));
  assert.notEqual(keyIdOf(key), keyIdOf(newPhotoKey()));
  assert.throws(() => keyIdOf(new Uint8Array(16)));
});

test('the recovery phrase is 24 list words that give the key back; four letters a word is enough; a typo is caught', () => {
  assert.equal(WORDS.length, 2048);
  assert.equal(new Set(WORDS.map((w) => w.slice(0, 4))).size, 2048, 'first four letters unique');
  for (let i = 0; i < 20; i++) {
    const key = newPhotoKey();
    const words = phraseOf(key);
    assert.equal(words.length, 24);
    const back = keyOfPhrase(words.join(' '));
    assert.ok(back.ok && Buffer.from(back.key).equals(Buffer.from(key)));
    const short = keyOfPhrase(`  ${words.map((w) => w.slice(0, 4).toUpperCase()).join('\n')} `);
    assert.ok(short.ok && Buffer.from(short.key).equals(Buffer.from(key)));
  }
  const words = phraseOf(newPhotoKey());
  const swapped = [...words];
  swapped[3] = WORDS[(WORDS.indexOf(words[3]!) + 1) % 2048]!;
  const bad = keyOfPhrase(swapped.join(' '));
  assert.ok(!bad.ok && /does not check out/.test(bad.reason));
  const few = keyOfPhrase(words.slice(0, 23).join(' '));
  assert.ok(!few.ok && /24 words/.test(few.reason));
  const odd = keyOfPhrase([...words.slice(0, 23), 'qqqq'].join(' '));
  assert.ok(!odd.ok && /Word 24/.test(odd.reason));
});

test('metadata segments go (EXIF with its location, comments); what a decoder needs stays', () => {
  const jpeg = fakeJpeg();
  assert.ok(hasMetadata(jpeg));
  const clean = stripJpegMetadata(jpeg);
  assert.ok(!hasMetadata(clean));
  assert.deepEqual(headerMarkers(clean), [0xe0, 0xdb, 0xc0, 0xc4, 0xda]);
  assert.ok(!contains(clean, new Uint8Array(ascii('GPS'))));
  assert.ok(!contains(clean, new Uint8Array(ascii('Pixel'))));
  assert.deepEqual(clean.subarray(clean.length - 7), new Uint8Array([0x12, 0x34, 0x56, 0x78, 0x9a, 0xff, 0xd9]), 'scan data untouched');
  assert.throws(() => stripJpegMetadata(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), NotAJpeg);
});

/** Files in memory, recording every write. */
function memFiles() {
  const m = new Map<string, Uint8Array>();
  const writes: Uint8Array[] = [];
  const files: PhotoFiles = {
    read: async (id) => m.get(id) ?? null,
    write: async (id, b) => void (m.set(id, b), writes.push(b)),
    remove: async (id) => void m.delete(id),
    list: async () => [...m.keys()],
  };
  return { files, m, writes };
}

/** A fake Supabase TUS endpoint and object store, recording every request. */
function fakeStorage(o: { failPatchOnce?: boolean } = {}) {
  const uploads = new Map<string, { length: number; data: number[]; object: string }>();
  const objects = new Map<string, Uint8Array>();
  const requests: { method: string; url: string; headers: Record<string, string>; body?: Uint8Array }[] = [];
  let n = 0;
  let failed = false;
  const http: Http = async (method, url, headers, body) => {
    requests.push({ method, url, headers, body });
    const res = (status: number, h: Record<string, string> = {}) => ({ status, header: (k: string) => h[k.toLowerCase()] ?? null, text: async () => '' });
    if (method === 'POST' && url.endsWith('/upload/resumable')) {
      const meta = Object.fromEntries(headers['upload-metadata']!.split(',').map((kv) => kv.split(' ')).map(([k, v]) => [k, atob(v!)]));
      if (meta.bucketName !== 'body-photos') return res(400);
      const loc = `https://store/upload/resumable/u${++n}`;
      uploads.set(loc, { length: Number(headers['upload-length']), data: [], object: meta.objectName! });
      return res(201, { location: loc });
    }
    const u = uploads.get(url);
    if (method === 'HEAD') return u ? res(200, { 'upload-offset': String(u.data.length) }) : res(404);
    if (method === 'PATCH') {
      if (!u) return res(404);
      if (Number(headers['upload-offset']) !== u.data.length) return res(409);
      if (o.failPatchOnce && !failed) {
        // Half the chunk arrives, then the connection drops.
        failed = true;
        u.data.push(...body!.subarray(0, Math.floor(body!.length / 2)));
        throw new Error('connection reset');
      }
      u.data.push(...body!);
      if (u.data.length === u.length) objects.set(u.object, new Uint8Array(u.data));
      return res(204, { 'upload-offset': String(u.data.length) });
    }
    if (method === 'DELETE') {
      if (u) uploads.delete(url);
      const m = /\/object\/body-photos\/(.+)$/.exec(url);
      if (m) objects.delete(m[1]!);
      return res(204);
    }
    return res(400);
  };
  return { http, uploads, objects, requests };
}

async function setup(o: { failPatchOnce?: boolean; token?: string | null; consented?: boolean } = {}) {
  const t = lifestyleEngine({ now: () => new Date('2026-12-20T03:00:00.000Z'), consented: o.consented });
  const { engine } = t;
  const refused: { photoId: string; reason: string }[] = [];
  const store = fakeStorage(o);
  const mem = memFiles();
  const ran: { name: string; input: unknown }[] = [];
  const queue = createPhotoQueue({
    owner: OWNER,
    storageUrl: 'https://store',
    token: async () => (o.token === undefined ? 'jwt' : o.token),
    http: store.http,
    files: mem.files,
    drafts: engine.drafts,
    held: () => heldPhotoIds(engine.drafts),
    run: async (name, input) => {
      ran.push({ name, input });
      return engine.run(name, input);
    },
    refused: (item, reason) => refused.push({ photoId: item.photoId, reason }),
  });
  const key = { key: newPhotoKey(), keyId: '' };
  key.keyId = keyIdOf(key.key);
  // The account names the key (the phone that made it did, online: set_photo_key), as the pull brings it.
  engine.sql.runSync(`INSERT INTO main.photo_keys (owner_id, key_id, created_at, seq, version) VALUES (?, ?, '2026-12-01T00:00:00.000Z', 1, 1)`, OWNER, key.keyId);
  const item = (id: string): Omit<UploadItem, 'uploadUrl' | 'attempts' | 'keyId'> => ({ photoId: id, at: '2026-12-20T08:30:00.000+05:30', pose: 'front', width: 1200, height: 1600 });
  return { engine, store, mem, ran, queue, key, item, refused };
}

const PHOTO = '0b8a3f8e-6b47-4d3f-9a59-6c3c8a7d1e01';

test('keeping a photo writes only sealed, metadata-free bytes and queues it; the upload sends only those; the row comes after', async () => {
  const { engine, store, mem, ran, queue, key, item } = await setup();
  const plain = fakeJpeg();
  await keepPhoto({ owner: OWNER, item: item(PHOTO), jpeg: plain, key, files: mem.files, queue });
  assert.equal(mem.writes.length, 1);
  const sealed = mem.writes[0]!;
  const clean = stripJpegMetadata(plain);
  assert.deepEqual(openPhoto(key.key, photoAad(OWNER, PHOTO), sealed), clean, 'the file opens to the stripped JPEG');
  assert.deepEqual(queue.pending().map((p) => [p.photoId, p.keyId, p.uploadUrl]), [[PHOTO, key.keyId, null]]);
  assert.equal(engine.read('body_photos').length, 0, 'no row before the upload');

  assert.equal(await queue.run(), 'done');
  // No plain byte left the phone: every body sent is part of the sealed file, none holds the JPEG's start.
  const bodies = store.requests.filter((r) => r.body).map((r) => r.body!);
  assert.ok(bodies.length > 0);
  for (const b of bodies) {
    assert.ok(contains(sealed, b), 'a body is a piece of the sealed file');
    assert.ok(!contains(b, clean.subarray(0, 6)), 'no JPEG header in what was sent');
    assert.ok(!contains(b, clean.subarray(clean.length - 7)), 'no scan data in what was sent');
  }
  assert.ok(store.requests.every((r) => r.headers.authorization === 'Bearer jwt' && r.headers['tus-resumable'] === '1.0.0'));
  assert.deepEqual(store.objects.get(`${OWNER}/${PHOTO}.jpg`), sealed, 'the bucket holds exactly the sealed file');
  assert.deepEqual(ran.map((r) => r.name), ['record_body_photo'], 'recorded once, after the upload');
  const [row] = engine.read('body_photos');
  assert.equal(row!.key_id, key.keyId);
  assert.equal(row!.cipher, 'aes-256-gcm');
  assert.equal(row!.storage_path, `${OWNER}/${PHOTO}.jpg`);
  assert.deepEqual(queue.pending(), []);
  assert.deepEqual(engine.drafts.get(QUEUE_DRAFT.kind, QUEUE_DRAFT.id), []);

  // Reading it back opens the local sealed copy; a phone without the key sees it locked.
  const read = await readPhoto({ owner: OWNER, photoId: PHOTO, keyId: key.keyId, key, files: mem.files, download: async () => null });
  assert.ok(read.kind === 'ok' && Buffer.from(read.jpeg).equals(Buffer.from(clean)));
  assert.equal((await readPhoto({ owner: OWNER, photoId: PHOTO, keyId: key.keyId, key: null, files: mem.files, download: async () => null })).kind, 'locked');
});

test('a photo with no local copy downloads its sealed object, keeps it and opens it', async () => {
  const { store, mem, queue, key, item } = await setup();
  await keepPhoto({ owner: OWNER, item: item(PHOTO), jpeg: fakeJpeg(), key, files: mem.files, queue });
  await queue.run();
  mem.m.clear();
  const read = await readPhoto({ owner: OWNER, photoId: PHOTO, keyId: key.keyId, key, files: mem.files, download: async () => store.objects.get(`${OWNER}/${PHOTO}.jpg`) ?? null });
  assert.equal(read.kind, 'ok');
  assert.ok(mem.m.has(PHOTO), 'kept for next time');
});

test('an interrupted upload resumes from the offset the server reached, with nothing sent twice', async () => {
  const { store, mem, ran, queue, key, item } = await setup({ failPatchOnce: true });
  await keepPhoto({ owner: OWNER, item: item(PHOTO), jpeg: fakeJpeg(), key, files: mem.files, queue });
  assert.equal(await queue.run(), 'waiting', 'the drop stops the run');
  assert.equal(ran.length, 0, 'not recorded while incomplete');
  const p = queue.pending()[0]!;
  assert.ok(p.uploadUrl, 'the upload url is kept');
  assert.equal(p.attempts, 1);
  assert.equal(await queue.run(), 'done');
  const heads = store.requests.filter((r) => r.method === 'HEAD');
  assert.equal(heads.length, 1, 'asked the server where it got to');
  const patches = store.requests.filter((r) => r.method === 'PATCH');
  assert.equal(Number(patches[1]!.headers['upload-offset']), Math.floor(mem.m.get(PHOTO)!.length / 2), 'sent from where it stopped');
  assert.equal(store.requests.filter((r) => r.method === 'POST').length, 1, 'one upload, resumed');
  assert.deepEqual(store.objects.get(`${OWNER}/${PHOTO}.jpg`), mem.m.get(PHOTO));
  assert.deepEqual(ran.map((r) => r.name), ['record_body_photo']);
  assert.ok(TUS_CHUNK_BYTES > mem.m.get(PHOTO)!.length, 'a photo is one chunk');
});

test('a photo deleted before its upload finished cancels it: no row, no object, no file', async () => {
  const { engine, store, mem, queue, key, item } = await setup({ failPatchOnce: true });
  await keepPhoto({ owner: OWNER, item: item(PHOTO), jpeg: fakeJpeg(), key, files: mem.files, queue });
  await queue.run();
  await queue.cancel(PHOTO);
  assert.deepEqual(queue.pending(), []);
  assert.ok(!mem.m.has(PHOTO));
  assert.equal(store.uploads.size, 0, 'the TUS upload was terminated');
  assert.ok(store.requests.some((r) => r.method === 'DELETE' && r.url.endsWith(`/object/body-photos/${OWNER}/${PHOTO}.jpg`)));
  assert.equal(await queue.run(), 'done');
  assert.equal(engine.read('body_photos').length, 0);
});

test('signed out, the queue sends nothing and waits', async () => {
  const { store, mem, queue, key, item } = await setup({ token: null });
  await keepPhoto({ owner: OWNER, item: item(PHOTO), jpeg: fakeJpeg(), key, files: mem.files, queue });
  assert.equal(await queue.run(), 'waiting');
  assert.equal(store.requests.length, 0);
  assert.equal(queue.pending().length, 1);
});

test('the photo row never reaches agents: record and delete are app-only commands', async () => {
  const { engine } = await setup();
  const { COMMANDS } = await import('@swole/shared');
  for (const name of ['record_body_photo', 'delete_body_photo', 'log_cycle_marker', 'delete_cycle_marker']) assert.deepEqual(COMMANDS.find((c) => c.name === name)!.actors, ['app'], name);
  assert.ok(engine);
});

test('a photo the record command refuses (no consent, another key) is gone everywhere and said so, never retried for good', async () => {
  const { engine, store, mem, queue, key, item, refused } = await setup();
  // The health-data consent is withdrawn after the photo was taken.
  await engine.run('withdraw_consent', { purpose: 'health_data' });
  await keepPhoto({ owner: OWNER, item: item(PHOTO), jpeg: fakeJpeg(), key, files: mem.files, queue });
  assert.equal(await queue.run(), 'done');
  assert.deepEqual(queue.pending(), [], 'off the queue');
  assert.equal(store.objects.size, 0, 'the object left the bucket');
  assert.equal(store.uploads.size, 0);
  assert.ok(!mem.m.has(PHOTO), 'and the phone');
  assert.deepEqual(refused.map((r) => r.photoId), [PHOTO]);
  assert.match(refused[0]!.reason, /Lifestyle tab/);
  assert.equal(engine.read('body_photos').length, 0);

  // Sealed with a key the account doesn't name (a second phone's own).
  await engine.run('give_consent', { purpose: 'health_data', noticeVersion: (await import('@swole/shared')).CONSENT_NOTICES.health_data.version });
  const other = { key: newPhotoKey(), keyId: '' };
  other.keyId = keyIdOf(other.key);
  await keepPhoto({ owner: OWNER, item: item('0b8a3f8e-6b47-4d3f-9a59-6c3c8a7d1e02'), jpeg: fakeJpeg(), key: other, files: mem.files, queue });
  assert.equal(await queue.run(), 'done');
  assert.equal(refused.length, 2);
  assert.equal(store.objects.size, 0);
});

function deletesFor(t: Awaited<ReturnType<typeof setup>>, now: { ms: number }) {
  return createPhotoDeletes({
    drafts: t.engine.drafts,
    now: () => new Date(now.ms),
    queue: t.queue,
    files: t.mem.files,
    recorded: (id) => t.engine.read('body_photos', { id }, [], 1).length > 0,
    deleteRow: (id) => t.engine.run('delete_body_photo', { photoId: id }),
  });
}

test('delete with Undo: the photo is held, Undo keeps it whole; past its time the row, the object job and the file go', async () => {
  const t = await setup();
  const now = { ms: Date.parse('2026-12-20T03:00:00.000Z') };
  await keepPhoto({ owner: OWNER, item: t.item(PHOTO), jpeg: fakeJpeg(), key: t.key, files: t.mem.files, queue: t.queue });
  await t.queue.run();
  const d = deletesFor(t, now);
  d.hold(PHOTO, 6000);
  assert.deepEqual(d.held().map((h) => h.photoId), [PHOTO]);
  assert.equal(await d.settle(), 0, 'not yet');
  assert.ok(d.undo(PHOTO));
  now.ms += 7000;
  assert.equal(await d.settle(), 0, 'undone: nothing runs');
  assert.equal(t.engine.read('body_photos').length, 1);
  assert.ok(t.mem.m.has(PHOTO));

  d.hold(PHOTO, 6000);
  now.ms += 6000;
  assert.equal(await d.settle(), 1);
  assert.equal(t.engine.read('body_photos').length, 0);
  assert.ok(!t.mem.m.has(PHOTO));
  assert.equal(d.undo(PHOTO), false, 'too late for Undo');
  assert.deepEqual(d.held(), []);
});

test('a delete asked while the photo showed as uploading, run after its upload was recorded, deletes the row (no row left pointing at nothing)', async () => {
  const t = await setup();
  const now = { ms: Date.parse('2026-12-20T03:00:00.000Z') };
  await keepPhoto({ owner: OWNER, item: t.item(PHOTO), jpeg: fakeJpeg(), key: t.key, files: t.mem.files, queue: t.queue });
  const d = deletesFor(t, now);
  // The upload was under way when the delete was asked, and finishes during the Undo time.
  const uploading = t.queue.run();
  d.hold(PHOTO, 6000);
  await uploading;
  assert.equal(t.engine.read('body_photos').length, 1);
  now.ms += 6000;
  await d.settle();
  assert.equal(t.engine.read('body_photos').length, 0);
  // And one still uploading when its time comes leaves the queue with its upload.
  const second = '0b8a3f8e-6b47-4d3f-9a59-6c3c8a7d1e03';
  await keepPhoto({ owner: OWNER, item: t.item(second), jpeg: fakeJpeg(), key: t.key, files: t.mem.files, queue: t.queue });
  d.hold(second, 0);
  await d.settle();
  assert.deepEqual(t.queue.pending(), []);
  assert.ok(!t.mem.m.has(second));
  assert.equal(await t.queue.run(), 'done');
  assert.equal(t.engine.read('body_photos').length, 0);
});

test('a queued photo whose delete is held is not uploaded meanwhile; after Undo it is', async () => {
  const t = await setup();
  const now = { ms: Date.parse('2026-12-20T03:00:00.000Z') };
  await keepPhoto({ owner: OWNER, item: t.item(PHOTO), jpeg: fakeJpeg(), key: t.key, files: t.mem.files, queue: t.queue });
  const d = deletesFor(t, now);
  d.hold(PHOTO, 6000);
  assert.equal(await t.queue.run(), 'done', 'nothing else waits');
  assert.equal(t.store.requests.length, 0, 'not a byte sent');
  assert.equal(t.engine.read('body_photos').length, 0, 'not recorded');
  assert.ok(d.undo(PHOTO));
  assert.equal(await t.queue.run(), 'done');
  assert.equal(t.engine.read('body_photos').length, 1);
});

test('sealed copies of photos that are gone leave the phone; recorded, queued and held ones stay', async () => {
  const { mem } = await setup();
  for (const id of ['row', 'queued', 'held', 'gone']) mem.m.set(id, new Uint8Array([1]));
  const keep = new Set(['row', 'queued', 'held']);
  assert.equal(await sweepPhotoFiles(mem.files, (id) => keep.has(id)), 1);
  assert.deepEqual([...mem.m.keys()].sort(), ['held', 'queued', 'row']);
});

test('the photo key step: set up only while the account names no key; restore when it names one this phone lacks or differs from; open only once the mirror shows its own', () => {
  assert.equal(photoKeyStep(null, null), 'set_up');
  assert.equal(photoKeyStep(null, 'k1'), 'restore', 'a second phone never makes a second key');
  assert.equal(photoKeyStep('k2', 'k1'), 'restore', 'made offline on a second phone');
  assert.equal(photoKeyStep('k1', 'k1'), 'open');
  assert.equal(photoKeyStep('k1', null), 'waiting', 'named online, its row not pulled yet: no photo is taken (its record would be refused here)');
});

test('the photo lock is passed per user: another account on the phone checks its own, and signing out forgets it', async () => {
  let checks = 0;
  const lock = createPhotoLock({ isOn: async () => true, check: async () => (checks++, true) });
  assert.ok(await lock.unlock('a'));
  assert.ok(await lock.unlock('a'));
  assert.equal(checks, 1);
  assert.ok(await lock.unlock('b'));
  assert.equal(checks, 2, 'b passed its own check');
  lock.forget('a');
  await lock.unlock('a');
  assert.equal(checks, 3);
  lock.forget();
  await lock.unlock('b');
  assert.equal(checks, 4, 'backgrounding forgets everyone');
  const off = createPhotoLock({ isOn: async () => false, check: async () => false });
  assert.ok(await off.unlock('a'));
});
