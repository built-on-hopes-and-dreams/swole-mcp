import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { SYNC_PULL_LIMIT, syncPullResponseSchema, syncPushResponseSchema } from '@swole/shared';
import { buildApp } from '../app.js';
import { supabaseTokenVerifier } from '../auth/verify.js';
import { decodeCursor, encodeCursor } from './routes.js';
import type { LibraryStore, PullCursor, PushChange, PullRow } from './store.js';

const SUPABASE_URL = 'https://example.supabase.co';
const USER_ID = '7d8f1a52-3c3e-4b8a-9a40-2f8f0c1d2e3f';
const X = '22222222-2222-4222-8222-222222222222';
const T = '2026-12-01T10:00:00.000Z';

function fakeStore(rows: PullRow[] = []) {
  const pushed: PushChange[][] = [];
  const pulls: (PullCursor | null)[] = [];
  const store: LibraryStore = {
    catalog: async (_t, since) => ({ version: 3, exercises: since < 3 ? [{ doc: { id: 'cat-x' }, deleted: false }] : [] }),
    push: async (_t, changes) => {
      pushed.push(changes);
      return changes.map((c) => ({ seq: c.seq, status: 'ok' as const }));
    },
    pull: async (_t, after, limit) => {
      pulls.push(after);
      const from = after ? rows.findIndex((r) => r.key === after.key) + 1 : 0;
      return rows.slice(from, from + limit);
    },
  };
  return { store, pushed, pulls };
}

async function setup(rows?: PullRow[]) {
  const { publicKey, privateKey } = await generateKeyPair('ES256');
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256' }] });
  const token = await new SignJWT({ role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
    .setSubject(USER_ID).setIssuer(`${SUPABASE_URL}/auth/v1`).setAudience('authenticated').setIssuedAt().setExpirationTime('1h')
    .sign(privateKey);
  const fake = fakeStore(rows);
  const app = buildApp({ verifyToken: supabaseTokenVerifier(SUPABASE_URL, jwks), library: fake.store });
  const call = (method: 'GET' | 'POST', url: string, payload?: object) =>
    app.inject({ method, url, payload, headers: { authorization: `Bearer ${token}` } });
  return { app, call, ...fake };
}

const customDoc = (over: object = {}) => ({
  id: X, name: 'Cable fly', muscles: [{ slug: 'chest', share: 1 }], metrics: ['load', 'reps'], updatedAt: T, ...over,
});

test('catalogue delta needs a sign-in and a whole-number version', async () => {
  const { app, call } = await setup();
  assert.equal((await app.inject({ method: 'GET', url: '/exercises' })).statusCode, 401);
  assert.equal((await call('GET', '/exercises?since=1')).json().exercises.length, 1);
  assert.equal((await call('GET', '/exercises?since=3')).json().exercises.length, 0);
  for (const bad of ['-1', 'abc', '1.5']) assert.equal((await call('GET', `/exercises?since=${bad}`)).statusCode, 400);
  await app.close();
});

test('push validates every document and passes only valid ones on', async () => {
  const { app, call, pushed } = await setup();
  const res = await call('POST', '/sync/push', {
    changes: [
      { seq: 1, entity: 'exercise', id: X, op: 'upsert', doc: customDoc(), updatedAt: T },
      { seq: 2, entity: 'exercise', id: X, op: 'upsert', doc: customDoc({ name: '' }), updatedAt: T },
      { seq: 3, entity: 'exercise', id: 'cat-bench', op: 'upsert', doc: customDoc(), updatedAt: T },
      { seq: 4, entity: 'exercise_pref', id: 'cat-bench', op: 'upsert', doc: { exerciseId: 'cat-bench', favorite: true, note: '', updatedAt: T }, updatedAt: T },
      { seq: 5, entity: 'workout', id: X, op: 'delete', doc: null, updatedAt: T },
      { seq: 6, entity: 'exercise', id: X, op: 'upsert', doc: customDoc({ muscles: [{ slug: 'nope', share: 1 }] }), updatedAt: T },
    ],
  });
  assert.equal(res.statusCode, 200);
  const { results } = syncPushResponseSchema.parse(res.json());
  assert.deepEqual(results.map((r) => [r.seq, r.status]), [[1, 'ok'], [2, 'rejected'], [3, 'rejected'], [4, 'ok'], [5, 'ok'], [6, 'rejected']]);
  assert.deepEqual(pushed[0]!.map((c) => c.seq), [1, 4, 5]);
  // Defaults are filled in by the schema before storing.
  assert.equal((pushed[0]![0]!.doc as { defaultSetCount: number }).defaultSetCount, 3);
  assert.equal((await call('POST', '/sync/push', { changes: [] })).statusCode, 400);
  await app.close();
});

test('pull pages through with an opaque cursor of change numbers', async () => {
  const rows: PullRow[] = Array.from({ length: SYNC_PULL_LIMIT + 5 }, (_, i) => ({
    entity: 'exercise_pref', id: `cat-${i}`, doc: { exerciseId: `cat-${i}` }, updated_at: T, deleted: false,
    seq: i === SYNC_PULL_LIMIT - 1 ? '9007199254740993' : i, key: `exercise_pref:cat-${i}`,
  }));
  const { app, call, pulls } = await setup(rows);
  const first = syncPullResponseSchema.parse((await call('GET', '/sync/pull')).json());
  assert.equal(first.records.length, SYNC_PULL_LIMIT);
  assert.equal(first.more, true);
  const second = syncPullResponseSchema.parse((await call('GET', `/sync/pull?cursor=${first.cursor}`)).json());
  assert.equal(second.records.length, 5);
  assert.equal(second.more, false);
  assert.deepEqual(pulls[1], { seq: '9007199254740993', key: rows[SYNC_PULL_LIMIT - 1]!.key }, 'a big change number keeps every digit');
  const idle = syncPullResponseSchema.parse((await call('GET', `/sync/pull?cursor=${second.cursor}`)).json());
  assert.deepEqual([idle.records.length, idle.cursor], [0, second.cursor]);
  assert.equal((await call('GET', '/sync/pull?cursor=garbage')).statusCode, 400);
  await app.close();
});

test('a cursor from before change numbers starts the pull over', async () => {
  const { app, call, pulls } = await setup([]);
  const old = Buffer.from(JSON.stringify({ at: '2026-12-01 10:00:00.123456+00', key: 'workout:x' })).toString('base64url');
  const res = syncPullResponseSchema.parse((await call('GET', `/sync/pull?cursor=${old}`)).json());
  assert.equal(pulls[0], null);
  assert.equal(res.cursor, null, 'the old cursor is not handed back');
  await app.close();
});

test('cursor round-trips and rejects junk', () => {
  const c = { seq: '12345678901234567', key: 'workout:x' };
  assert.deepEqual(decodeCursor(encodeCursor(c)), c);
  assert.equal(decodeCursor(Buffer.from('{"v":2,"seq":"1.5","key":"k"}').toString('base64url')), null);
  assert.equal(decodeCursor(Buffer.from('{"v":2,"seq":"9223372036854775808","key":"k"}').toString('base64url')), null, 'past bigint');
  assert.equal(decodeCursor(Buffer.from('{"at":"nope","key":"k"}').toString('base64url')), null);
  assert.equal(decodeCursor(Buffer.from('{"at":"2026-12-01T10:00:00Z","key":"k"}').toString('base64url')), 'restart');
});
