// The photo key and photo records against the real server (R1): two phones making a key at once end
// with one key, kept only by the phone whose key the account named; a photo the phone recorded but the
// server refused (consent withdrawn on another phone) is settled when the refusal comes back through
// sync: its object and sealed copy go and the user is told. Skips without Postgres binaries.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { CONSENT_NOTICES } from '@swole/shared';
import { PG_BIN, startSyncKit, type SyncKit } from '../../../test/sync-kit';
import { keyIdOf, newPhotoKey } from './crypto';
import { checkKeySetup, nameNewPhotoKey } from './keySetup';
import { settleRefusedRecords } from './queue';

const u = (n: number) => `00000000-0000-4000-8000-${String(900 + n).padStart(12, '0')}`;
const USERS = [u(1), u(2)];

describe('photo key and records with the server', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let k: SyncKit;
  before(async () => {
    k = await startSyncKit(USERS);
  });
  after(async () => {
    await k?.stop();
  });

  test('two phones setting up a key at once: the account names one, only its phone keeps it, the other is sent to restore', async () => {
    const me = USERS[0]!;
    const a = await k.phone(me);
    const b = await k.phone(me);
    assert.equal((await checkKeySetup(a.engine)).kind, 'ready');
    assert.equal((await checkKeySetup(b.engine)).kind, 'ready', 'both pulled before either named a key');
    const ka = newPhotoKey();
    const kb = newPhotoKey();
    const kept: Record<string, string> = {};
    assert.equal((await nameNewPhotoKey(a.engine, ka, async (key) => void (kept.a = keyIdOf(key)))).kind, 'kept');
    assert.equal((await nameNewPhotoKey(b.engine, kb, async (key) => void (kept.b = keyIdOf(key)))).kind, 'taken');
    assert.deepEqual(kept, { a: keyIdOf(ka) });
    assert.equal(b.engine.read('photo_keys')[0]?.key_id, keyIdOf(ka), 'b pulled the account’s key');
    assert.equal(b.engine.rejected().length, 0, 'nothing under "Couldn’t sync"');
    assert.deepEqual(k.serverRows(me, 'photo_keys').map((r) => r.key_id), [keyIdOf(ka)]);
    // Offline, nothing is kept: the naming waits in the queue and Try again finishes it.
    const c = await k.phone(USERS[0]!);
    c.fail('offline', 50);
    assert.equal((await checkKeySetup(c.engine)).kind, 'offline');
  });

  test('a photo recorded here but refused by the server comes back through sync and is settled: object and copy go, the user is told', async () => {
    const me = USERS[1]!;
    const a = await k.phone(me);
    await a.engine.sync();
    await a.engine.run('give_consent', { purpose: 'health_data', noticeVersion: CONSENT_NOTICES.health_data.version });
    const key = newPhotoKey();
    assert.equal((await nameNewPhotoKey(a.engine, key, async () => {})).kind, 'kept');
    // Another phone withdraws the health-data consent; this one hasn't heard yet.
    const b = await k.phone(me);
    await b.engine.sync();
    await b.engine.run('withdraw_consent', { purpose: 'health_data' });
    await b.engine.sync();
    const photoId = randomUUID();
    await a.engine.run('record_body_photo', { photoId, at: '2026-12-20T08:30:00.000+05:30', pose: 'front', width: 1200, height: 1600, keyId: keyIdOf(key) });
    assert.equal(a.engine.read('body_photos').length, 1, 'recorded here: the queue let it go');
    await a.engine.sync();
    assert.equal(a.engine.read('body_photos').length, 0, 'the server’s truth');
    assert.equal(a.engine.rejected()[0]?.command, 'record_body_photo');
    const forgot: string[] = [];
    const told: string[] = [];
    const drafts = new Map<string, unknown>();
    await settleRefusedRecords(
      {
        rejected: () => a.engine.rejected(),
        discard: (id) => a.engine.discard(id),
        recorded: (id) => a.engine.read('body_photos', { id }, [], 1).length > 0,
        drafts: { get: <T,>(kind: string, id: string) => (drafts.get(`${kind}/${id}`) ?? null) as T | null, put: (kind, id, v) => void drafts.set(`${kind}/${id}`, v) },
        refused: (item, reason) => void told.push(`${item.photoId}: ${reason}`),
      },
      { forget: async (id) => (forgot.push(id), true) },
    );
    assert.deepEqual(forgot, [photoId], 'its object and sealed copy');
    assert.equal(told.length, 1);
    await a.engine.settled();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(a.engine.rejected().length, 0, 'it left "Couldn’t sync"');
  });
});
