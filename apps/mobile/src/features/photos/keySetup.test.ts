// Making the photo key (R1, R6): the Create screen's pull before "I've saved it", offline refused,
// the key kept only once a sync shows the account naming it, and the "already has a key" branch
// only for another key. Refusals of record_body_photo that come back through sync (settleRefusedRecords).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onlineManager } from '@tanstack/react-query';
import { keyIdOf, newPhotoKey } from './crypto';
import { CommandError } from '@swole/shared';
import { testEngine } from '../../../test/node-sqlite';
import { checkKeySetup, discardUnkeptNaming, nameNewPhotoKey, otherKeyNamed, restorePhotoKey, type KeySetupEngine } from './keySetup';

const OWNER_ID = '00000000-0000-4000-8000-0000000000b7';
import { createPhotoQueue, refusedPhotoIds, settleRefusedRecords, WATCHED_DRAFT, type Refusal } from './queue';
import type { Http } from '../../lib/storage/tus';

/** A phone and the server's one photo_keys row: run writes the mirror at once (optimistic) and queues; sync pushes then pulls. */
function fakeEngine(o: { offline?: boolean; slow?: boolean } = {}) {
  let mirror: string | null = null;
  let server: string | null = null;
  const queued: { changeId: string; keyId: string }[] = [];
  const rejected: { changeId: string; command: string; input: unknown }[] = [];
  const calls: string[] = [];
  let n = 0;
  const e: KeySetupEngine & { server(k: string): void; mirror(): string | null } = {
    async sync() {
      calls.push('sync');
      if (o.offline || o.slow) return;
      for (const q of queued.splice(0)) {
        if (server && server !== q.keyId) rejected.push({ changeId: q.changeId, command: 'set_photo_key', input: { keyId: q.keyId } });
        else server = q.keyId;
      }
      mirror = server;
    },
    status: () => ({ fault: o.slow || o.offline ? 'silent' : null, upgradeRequired: false }),
    async run(name, input) {
      calls.push(name);
      const keyId = (input as { keyId: string }).keyId;
      if (mirror && mirror !== keyId) throw new CommandError('conflict', 'Your account already has a photo key');
      mirror = keyId;
      const changeId = `c${++n}`;
      queued.push({ changeId, keyId });
      return { changeId };
    },
    read: () => (mirror ? [{ key_id: mirror }] : []),
    rejected: () => rejected,
    discard: (id) => void rejected.splice(rejected.findIndex((r) => r.changeId === id), 1),
    async undo() {
      throw new Error('a refused naming is dropped, not undone');
    },
    server: (k) => void (server = k),
    mirror: () => mirror,
  };
  return { e, calls, rejected };
}

test('a key may be made only after a good pull shows the account naming none; offline it may not', async () => {
  assert.equal((await checkKeySetup(fakeEngine().e, 'k-own')).kind, 'ready');
  assert.equal((await checkKeySetup(fakeEngine({ offline: true }).e, 'k-own')).kind, 'offline');
  const named = fakeEngine();
  named.e.server('k-other');
  assert.equal((await checkKeySetup(named.e, 'k-own')).kind, 'taken', 'the pull brought another phone’s key');
});

test('a sync that got no answer says what to do: connect when the phone is offline, else try again', async (t) => {
  const slow = await checkKeySetup(fakeEngine({ slow: true }).e, 'k-own');
  assert.ok(slow.kind === 'offline' && /Try again in a moment/.test(slow.reason) && !/offline|server/i.test(slow.reason));
  onlineManager.setOnline(false);
  t.after(() => onlineManager.setOnline(true));
  const offline = await checkKeySetup(fakeEngine({ offline: true }).e, 'k-own');
  assert.ok(offline.kind === 'offline' && /You're offline\. Connect/.test(offline.reason));
});

test('the phone keeps the key only once a sync shows the account naming it: a race lost or a failed sync keeps nothing', async () => {
  const key = newPhotoKey();
  const kept: string[] = [];
  const keep = async (k: Uint8Array) => void kept.push(keyIdOf(k));

  const ok = fakeEngine();
  assert.equal((await nameNewPhotoKey(ok.e, key, keep)).kind, 'kept');
  assert.deepEqual(kept, [keyIdOf(key)]);
  assert.deepEqual(ok.calls, ['set_photo_key', 'sync'], 'named through the engine, kept after the sync answered');

  // Another phone named its key between this one's pull and its tap: the push is refused, the pull brings the other key.
  kept.length = 0;
  const lost = fakeEngine();
  await lost.e.sync();
  lost.e.server('k-other');
  assert.equal((await nameNewPhotoKey(lost.e, key, keep)).kind, 'taken');
  assert.deepEqual(kept, [], 'nothing kept: no photo is ever sealed with a key the account doesn’t name');
  assert.deepEqual(lost.rejected, [], 'the screen said so: not also under "Didn’t save"');

  // Offline: the naming waits in the queue, the key is not kept; Try again finishes it.
  const offline = fakeEngine({ offline: true });
  assert.equal((await nameNewPhotoKey(offline.e, key, keep)).kind, 'offline');
  assert.equal(offline.e.mirror(), keyIdOf(key), 'the mirror shows it (optimistic), but the phone keeps nothing yet');
  assert.deepEqual(kept, []);
});

test('Try again after an offline "I’ve saved it" keeps that key: the account naming it is this screen’s own, not "already has a key"', async () => {
  const key = newPhotoKey();
  const keyId = keyIdOf(key);
  const kept: string[] = [];
  const keep = async (k: Uint8Array) => void kept.push(keyIdOf(k));
  let offline = true;
  const phone = fakeEngine({
    get offline() {
      return offline;
    },
  });
  assert.equal((await nameNewPhotoKey(phone.e, key, keep)).kind, 'offline');
  offline = false;
  // Try again: the pull brings the naming this phone pushed.
  const again = await checkKeySetup(phone.e, keyId);
  assert.equal(again.kind, 'ready');
  assert.equal(otherKeyNamed(phone.e.mirror(), keyId, again), false, 'the screen does not send the user to type 24 words');
  assert.equal((await nameNewPhotoKey(phone.e, key, keep)).kind, 'kept');
  assert.deepEqual(kept, [keyId]);
  assert.equal(phone.calls.filter((c) => c === 'set_photo_key').length, 1, 'named once');
});

test('Try again after an offline "I’ve saved it" finds another phone’s key: the refused naming leaves "Didn’t save", as the screen says so', async () => {
  const key = newPhotoKey();
  let offline = true;
  const phone = fakeEngine({
    get offline() {
      return offline;
    },
  });
  assert.equal((await nameNewPhotoKey(phone.e, key, async () => {})).kind, 'offline');
  phone.e.server('k-other');
  offline = false;
  assert.equal((await checkKeySetup(phone.e, keyIdOf(key))).kind, 'taken');
  assert.deepEqual(phone.rejected, [], 'not also under "Didn’t save"');
});

test('leaving the Create screen with an offline naming whose key the phone never kept takes the naming back: undone while queued, dropped once refused', async () => {
  const key = newPhotoKey();
  const { engine, sql } = testEngine(OWNER_ID);
  const r = await nameNewPhotoKey(engine, key, async () => assert.fail('nothing is kept offline'));
  assert.equal(r.kind, 'offline');
  assert.ok(r.kind === 'offline' && r.naming, 'the naming this call queued');
  await discardUnkeptNaming(engine, r.naming!);
  assert.deepEqual(engine.read('photo_keys'), [], 'the phone shows no key named');
  assert.deepEqual(
    sql.getAllSync<{ command: string }>('SELECT command FROM _pending ORDER BY id').map((x) => x.command),
    ['set_photo_key', 'undo_change'],
    'the server ends naming no key either',
  );

  // Refused already (another phone's key): the refusal leaves "Didn’t save".
  let offline = true;
  const phone = fakeEngine({
    get offline() {
      return offline;
    },
  });
  const named = await nameNewPhotoKey(phone.e, key, async () => {});
  phone.e.server('k-other');
  offline = false;
  await phone.e.sync();
  assert.equal(phone.rejected.length, 1);
  await discardUnkeptNaming(phone.e, (named as { naming: string }).naming);
  assert.deepEqual(phone.rejected, []);
});

test('a restored key is kept only once a sync shows the account naming it', async () => {
  const key = newPhotoKey();
  const kept: string[] = [];
  const keep = async (k: Uint8Array) => void kept.push(keyIdOf(k));
  const offline = fakeEngine({ offline: true });
  await offline.e.run('set_photo_key', { keyId: keyIdOf(key) });
  assert.equal((await restorePhotoKey(offline.e, key, keep)).kind, 'offline', 'named here a moment ago, unanswered: not kept');
  const other = fakeEngine();
  other.e.server('k-other');
  assert.equal((await restorePhotoKey(other.e, key, keep)).kind, 'other');
  const good = fakeEngine();
  good.e.server(keyIdOf(key));
  assert.equal((await restorePhotoKey(good.e, key, keep)).kind, 'kept');
  assert.deepEqual(kept, [keyIdOf(key)]);
});

test('the Create screen says "already has a photo key" only for another key, never for its own landing', () => {
  assert.equal(otherKeyNamed(null, 'k1', { kind: 'ready' }), false);
  assert.equal(otherKeyNamed('k1', 'k1', { kind: 'ready' }), false, 'its own key, pulled before the screen closes');
  assert.equal(otherKeyNamed('k2', 'k1', { kind: 'ready' }), true);
  assert.equal(otherKeyNamed(null, 'k1', { kind: 'taken' }), true);
});

function refusals(list: Refusal[], recorded = new Set<string>()) {
  const drafts = new Map<string, unknown>();
  const discarded: string[] = [];
  const told: string[] = [];
  const forgot: string[] = [];
  let signedIn = true;
  const deps = {
    rejected: () => list.filter((r) => !discarded.includes(r.changeId)),
    discard: (id: string) => void discarded.push(id),
    recorded: (id: string) => recorded.has(id),
    drafts: { get: <T,>(k: string, id: string) => (drafts.get(`${k}/${id}`) ?? null) as T | null, put: (k: string, id: string, v: unknown) => void drafts.set(`${k}/${id}`, v) },
    refused: (i: { photoId: string }) => void told.push(i.photoId),
  };
  const queue = { forget: async (id: string) => (signedIn ? (forgot.push(id), true) : false) };
  return { deps, queue, discarded, told, forgot, drafts, signOut: () => void (signedIn = false), signIn: () => void (signedIn = true) };
}
const rec = (changeId: string, photoId: string, code: Refusal['error']['error']): Refusal => ({
  changeId,
  command: 'record_body_photo',
  input: { photoId, at: '2026-12-20T08:30:00.000+05:30', pose: 'front', width: 1, height: 1, keyId: 'k1' },
  error: { error: code, message: `refused: ${code}`, detail: {} },
});

test('a record_body_photo the server refused for good after the phone ran it: object and copy go, the user is told, it leaves the list', async () => {
  const r = refusals([rec('c1', 'p1', 'forbidden'), { changeId: 'c2', command: 'log_weight', input: {}, error: { error: 'invalid', message: 'x', detail: {} } }]);
  r.signOut();
  await settleRefusedRecords(r.deps, r.queue);
  assert.deepEqual(r.discarded, [], 'signed out: kept for later, copy included');
  assert.deepEqual(refusedPhotoIds(r.deps.rejected()), ['p1'], 'the sweep keeps its copy');
  r.signIn();
  await settleRefusedRecords(r.deps, r.queue);
  assert.deepEqual(r.forgot, ['p1']);
  assert.deepEqual(r.discarded, ['c1']);
  assert.deepEqual(r.told, ['p1']);
});

test('a refusal a retry might change keeps the copy until Try again records it or Discard drops it (then object and copy go)', async () => {
  const list = [rec('c1', 'p1', 'internal'), rec('c2', 'p2', 'internal')];
  const recorded = new Set<string>();
  const r = refusals(list, recorded);
  await settleRefusedRecords(r.deps, r.queue);
  assert.deepEqual(r.forgot, []);
  assert.deepEqual(r.drafts.get(`${WATCHED_DRAFT.kind}/${WATCHED_DRAFT.id}`), ['p1', 'p2']);
  // p1: Try again recorded it. p2: Discard.
  recorded.add('p1');
  list.length = 0;
  await settleRefusedRecords(r.deps, r.queue);
  assert.deepEqual(r.forgot, ['p2']);
  assert.deepEqual(r.told, [], 'the user discarded it: no notice');
  assert.deepEqual(r.drafts.get(`${WATCHED_DRAFT.kind}/${WATCHED_DRAFT.id}`), []);
});

test('a refusal keeps its record and sealed copy until the bucket says the object is gone (2xx, 404, or 400 NoSuchKey), not on a failed or refused delete', async () => {
  let answer: number | 'offline' | 'no such key' = 'offline';
  const deletes: string[] = [];
  const http: Http = async (method, url) => {
    if (method !== 'DELETE') throw new Error(`unexpected ${method}`);
    deletes.push(url);
    if (answer === 'offline') throw new Error('network down');
    // Supabase Storage's answer for an object that isn't there (storage-api renders a 4xx error as HTTP 400).
    if (answer === 'no such key') return { status: 400, header: () => null, text: async () => JSON.stringify({ statusCode: '404', code: 'NoSuchKey', error: 'not_found', message: 'Object not found' }) };
    const status = answer;
    return { status, header: () => null, text: async () => (status === 403 ? JSON.stringify({ statusCode: '403', code: 'AccessDenied', error: 'Unauthorized', message: 'Access denied' }) : '') };
  };
  const copies = new Set(['p1']);
  const store = new Map<string, unknown>();
  const queue = createPhotoQueue({
    owner: 'u1',
    storageUrl: 'https://store',
    token: async () => 'jwt',
    http,
    files: { read: async () => null, write: async () => {}, remove: async (id) => void copies.delete(id), list: async () => [...copies] },
    drafts: { get: <T,>(k: string, id: string) => (store.get(`${k}/${id}`) ?? null) as T | null, put: (k, id, v) => void store.set(`${k}/${id}`, v) },
    run: async () => null,
    held: () => [],
    refused: () => {},
  });
  const r = refusals([rec('c1', 'p1', 'forbidden')]);
  for (const a of ['offline', 500, 403] as const) {
    answer = a;
    await settleRefusedRecords(r.deps, queue);
    assert.deepEqual(r.discarded, [], `${a}: the refusal stays listed`);
    assert.ok(copies.has('p1'), `${a}: the sealed copy stays`);
    assert.deepEqual(r.told, []);
  }
  answer = 404;
  await settleRefusedRecords(r.deps, queue);
  assert.deepEqual(r.discarded, ['c1'], 'nothing in the bucket: settled');
  assert.ok(!copies.has('p1'));
  assert.deepEqual(r.told, ['p1']);
  assert.equal(deletes.length, 4);

  // The same, with Storage's own answer for a missing object.
  copies.add('p2');
  const r2 = refusals([rec('c2', 'p2', 'forbidden')]);
  answer = 'no such key';
  await settleRefusedRecords(r2.deps, queue);
  assert.deepEqual(r2.discarded, ['c2'], 'Storage says no such object: settled');
  assert.ok(!copies.has('p2'));
});
