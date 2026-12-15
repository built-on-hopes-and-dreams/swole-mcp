import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { feedPageSchema, myPrivacyResponseSchema, DEFAULT_PRIVACY } from '@swole/shared';
import { buildApp } from '../app.js';
import { supabaseTokenVerifier } from '../auth/verify.js';
import type { LibraryStore } from '../library/store.js';
import type { PushMessage } from './push.js';
import type { SocialFn, SocialStore } from './store.js';

const SUPABASE_URL = 'https://example.supabase.co';
const ME = '7d8f1a52-3c3e-4b8a-9a40-2f8f0c1d2e3f';
const FRIEND = '6c6f1a52-3c3e-4b8a-9a40-2f8f0c1d2e3f';
const W1 = '11111111-1111-4111-8111-111111111111';
const S1 = '33333333-3333-4333-8333-333333333333';
const EX = 'aaaaaaaa-0000-4000-8000-000000000001';
const SET1 = 'aaaaaaaa-0000-4000-8000-000000000002';
const SET2 = 'aaaaaaaa-0000-4000-8000-000000000003';
const t = '2026-12-10T10:00:00.000Z';

const friendCard = { id: FRIEND, username: 'bob', displayName: 'Bob', avatarPath: `${FRIEND}/a.jpg`, providerAvatarUrl: null, relationship: 'friends', requestId: null };
const workout = {
  id: W1, name: 'Pull day', templateId: null, startedAt: t, endedAt: t, note: 'felt tired', bodyMassKg: 81,
  exercises: [{
    id: EX, exerciseId: 'pull-up', name: 'Pull-up', metrics: ['added_load', 'reps'], setTypes: ['main'], display: { added_load: 'lb' }, note: 'elbow',
    sets: [
      { id: SET1, type: 'main', values: { added_load: 10, reps: 8 }, restSec: null, note: 'easy', doneAt: t },
      { id: SET2, type: 'main', values: { added_load: 20, reps: 5 }, restSec: null, note: '', doneAt: t },
    ],
  }],
  records: [
    { exerciseInstanceId: EX, setId: SET2, exerciseId: 'pull-up', kind: 'e1rm', value: 120, rank: 1 },
    { exerciseInstanceId: EX, setId: SET2, exerciseId: 'pull-up', kind: 'reps_at_weight', value: 8, rank: 1 },
  ],
  updatedAt: t,
};
const rawItem = (over: Record<string, unknown> = {}) => ({
  kind: 'workout', ownerId: FRIEND, id: W1, key: `workout.${FRIEND}.${W1}`, at: t, share: null, workout, edited: false,
  showBody: false, showRecords: true, hideWeights: false, cheers: 2, cheered: false, comments: 1, companions: [], ...over,
});

function fakeStore(answers: Partial<Record<SocialFn, (args: Record<string, unknown>) => unknown>>) {
  const calls: { fn: SocialFn; args: Record<string, unknown> }[] = [];
  const saved: unknown[] = [];
  const store: SocialStore = {
    async call<T>(fn: SocialFn, args: Record<string, unknown>) {
      calls.push({ fn, args });
      const a = answers[fn];
      return (a ? a(args) : null) as T | null;
    },
    saveSettings: async (_u, s, bio) => void saved.push({ s, bio }),
    report: async () => {},
    adminReports: async () => [],
    setReportStatus: async () => true,
    markRead: async () => {},
    savePushToken: async () => {},
    dropPushTokens: async () => {},
    dropPushToken: async () => {},
    bio: async () => '',
    isMinor: async () => false,
    avatarUrl: (p) => `${SUPABASE_URL}/storage/v1/object/public/avatars/${p}`,
  };
  return { store, calls, saved };
}

async function setup(answers: Parameters<typeof fakeStore>[0] = {}, library?: LibraryStore) {
  const { publicKey, privateKey } = await generateKeyPair('ES256');
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256' }] });
  const sign = (claims: Record<string, unknown> = {}) =>
    new SignJWT({ role: 'authenticated', ...claims })
      .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
      .setSubject(ME).setIssuer(`${SUPABASE_URL}/auth/v1`).setAudience('authenticated').setIssuedAt().setExpirationTime('1h')
      .sign(privateKey);
  const fake = fakeStore({ social_card: () => friendCard, social_body_fractions: () => ({ 'pull-up': 1 }), ...answers });
  const pushed: PushMessage[] = [];
  const app = buildApp({
    verifyToken: supabaseTokenVerifier(SUPABASE_URL, jwks),
    social: fake.store,
    push: async (m) => (pushed.push(...m), { deadTokens: [] }),
    admins: new Set(),
    ...(library ? { library } : {}),
  });
  const token = await sign();
  const call = (method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: object, tok = token) =>
    app.inject({ method, url, payload, headers: { authorization: `Bearer ${tok}` } });
  return { app, call, sign, pushed, ...fake };
}

const settle = () => new Promise((r) => setTimeout(r, 20));

test("agents' tokens never reach friends' data", async () => {
  const { app, call, sign, calls } = await setup({ social_items: () => [rawItem()] });
  const res = await call('GET', '/v1/social/feed', undefined, await sign({ client_id: 'agent-1' }));
  assert.equal(res.statusCode, 403);
  assert.equal(calls.length, 0);
  await app.close();
});

test("feed: friends get a viewer copy (no weigh-in, set or exercise notes, units, or body-derived figures)", async () => {
  const { app, call, calls } = await setup({ social_items: () => [rawItem()] });
  const res = await call('GET', '/v1/social/feed');
  assert.equal(res.statusCode, 200);
  const page = feedPageSchema.parse(res.json());
  const w = page.items[0]!.workout;
  assert.equal(w.note, null);
  assert.equal('bodyMassKg' in w, false);
  assert.deepEqual(w.records.map((r) => r.kind), ['reps_at_weight'], 'e1RM on a bodyweight lift needs body data');
  assert.equal(w.bodyFiguresHidden, true);
  assert.deepEqual(w.exercises[0]!.sets[0]!.values, { added_load: 10, reps: 8 });
  assert.equal(page.items[0]!.owner.avatarUrl, `${SUPABASE_URL}/storage/v1/object/public/avatars/${FRIEND}/a.jpg`);
  assert.equal(calls.find((c) => c.fn === 'social_items')!.args.viewer, ME, 'the viewer is always the caller');
  await app.close();
});

test('a set share shows that set only, with weights hidden when the owner chose so', async () => {
  const share = { id: S1, kind: 'set', workoutId: W1, exerciseInstanceId: EX, setId: SET2, caption: 'PR!', audience: 'friends', includeNote: true, hideWeights: true, createdAt: t, updatedAt: t };
  const { app, call } = await setup({ social_items: () => [rawItem({ kind: 'share', id: S1, key: `share.${FRIEND}.${S1}`, share, showBody: true })] });
  const page = feedPageSchema.parse((await call('GET', '/v1/social/feed')).json());
  const item = page.items[0]!;
  assert.deepEqual(item.share, { kind: 'set', caption: 'PR!' });
  assert.equal(item.workout.note, 'felt tired');
  assert.deepEqual(item.workout.exercises[0]!.sets.map((s) => s.id), [SET2]);
  assert.deepEqual(item.workout.exercises[0]!.sets[0]!.values, { reps: 5 });
  assert.equal(item.workout.weightsHidden, true);
  assert.deepEqual(item.workout.records.map((r) => r.kind), ['reps_at_weight'], 'weight-derived records go with the weights');
  await app.close();
});

test('privacy: nested settings merge, and body data can never be public', async () => {
  const { app, call, saved } = await setup({ social_settings_of: () => DEFAULT_PRIVACY });
  const ok = await call('PATCH', '/v1/social/me', { account: 'public', audiences: { workouts: 'everyone' }, bio: 'Lifting' });
  assert.equal(ok.statusCode, 200);
  myPrivacyResponseSchema.parse(ok.json());
  const s = (saved[0] as { s: typeof DEFAULT_PRIVACY; bio: string });
  assert.equal(s.s.account, 'public');
  assert.equal(s.s.audiences.workouts, 'everyone');
  assert.equal(s.s.audiences.records, 'friends');
  assert.equal(s.bio, 'Lifting');
  assert.equal((await call('PATCH', '/v1/social/me', { audiences: { body: 'everyone' } })).statusCode, 400);
  await app.close();
});

test('requests: limits answer 429, an accepted request pushes to the requester', async () => {
  let result = 'rate_limited';
  const { app, call, pushed } = await setup({
    social_request: () => ({ result }),
    social_answer_request: () => ({ result: 'accepted', notification: 'aaaaaaaa-0000-4000-8000-0000000000ff' }),
    social_claim_pushes: () => [{ id: 'n', kind: 'friend_accept', item: null, actor: { username: 'me', displayName: 'Me' }, tokens: ['ExponentPushToken[x]'] }],
  });
  assert.equal((await call('POST', '/v1/social/requests', { username: 'bob' })).statusCode, 429);
  result = 'sent';
  assert.equal((await call('POST', '/v1/social/requests', { username: 'bob' })).statusCode, 200);
  assert.equal((await call('POST', `/v1/social/requests/${S1}/accept`)).statusCode, 200);
  await settle();
  assert.equal(pushed.length, 1);
  assert.equal(pushed[0]!.body, 'Me accepted your friend request');
  assert.equal(pushed[0]!.data.path, 'notification/profile/me');
  assert.equal(pushed[0]!.channelId, 'social');
  await app.close();
});

test('search needs two characters; reports admin is hidden from everyone else', async () => {
  const { app, call } = await setup({ social_search: () => [friendCard] });
  assert.equal((await call('GET', '/v1/social/search?q=b')).statusCode, 400);
  assert.equal((await call('GET', '/v1/social/search?q=bo')).json().users[0].username, 'bob');
  assert.equal((await call('GET', '/v1/admin/reports')).statusCode, 404);
  await app.close();
});

test('a pushed workout runs the friends hook (tags, record notifications)', async () => {
  const library: LibraryStore = {
    catalog: async () => ({ version: 0, exercises: [] }) as never,
    push: async (_t, changes) => changes.map((c) => ({ seq: c.seq, status: 'ok' as const })),
    pull: async () => [],
  };
  const { app, call, calls } = await setup({ social_after_workout: () => [] }, library);
  const res = await call('POST', '/sync/push', { changes: [{ seq: 1, entity: 'workout', id: W1, op: 'upsert', updatedAt: t, doc: workout }] });
  assert.equal(res.statusCode, 200);
  await settle();
  assert.deepEqual(calls.filter((c) => c.fn === 'social_after_workout').map((c) => c.args), [{ owner: ME, workout: W1 }]);
  await app.close();
});
