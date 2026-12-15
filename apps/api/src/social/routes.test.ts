import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { feedPageSchema, myPrivacyResponseSchema, DEFAULT_PRIVACY, leaderboardResponseSchema, shareContentKey, workoutSchema } from '@swole/shared';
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
  kind: 'workout', ownerId: FRIEND, id: W1, key: `workout.${FRIEND}.${W1}`, at: t, share: null, workout,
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
  assert.deepEqual(w.records.map((r) => [r.kind, r.value]), [['e1rm', null], ['reps_at_weight', 8]], 'e1RM on a bodyweight lift keeps its medal, not its number');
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

test('a share is marked edited once what it shows changed, not when its audience did', async () => {
  const base = { id: S1, kind: 'workout', workoutId: W1, exerciseInstanceId: null, setId: null, caption: '', audience: 'friends', includeNote: false, hideWeights: false, createdAt: t, updatedAt: t } as const;
  const share = { ...base, contentKey: shareContentKey(workoutSchema.parse(workout), base) };
  const feed = async (w: object) => {
    const { app, call } = await setup({ social_items: () => [rawItem({ kind: 'share', id: S1, key: `share.${FRIEND}.${S1}`, share, workout: w })] });
    const page = feedPageSchema.parse((await call('GET', '/v1/social/feed')).json());
    await app.close();
    return page.items[0]!.edited;
  };
  assert.equal(await feed(workout), false);
  assert.equal(await feed({ ...workout, audience: 'friends' }), false);
  assert.equal(await feed({ ...workout, note: 'a note the share leaves out' }), false);
  assert.equal(await feed({ ...workout, name: 'Pull day 2' }), true);
});

test('see as (S7): only on your own profile does ?as= change who reads it', async () => {
  const self = { ...friendCard, id: ME, username: 'me', relationship: 'self' };
  const profile = (user: object) => ({ user, ownerId: ME, account: 'private', open: true, bio: null, friendsCount: 0, muted: false, body: null,
    can: { workouts: true, records: true, achievements: true, stats: false, body: false, friendsList: true, copy: false } });
  const { app, call, calls } = await setup({ social_profile: (a) => profile(a.viewer === ME ? self : { ...self, relationship: 'friends' }) });
  await call('GET', '/v1/social/users/me?as=friend');
  assert.equal(calls.filter((c) => c.fn === 'social_profile').at(-1)!.args.viewer, '00000000-0000-0000-0000-00000000f001');
  await call('GET', '/v1/social/users/me?as=public');
  assert.equal(calls.filter((c) => c.fn === 'social_profile').at(-1)!.args.viewer, '00000000-0000-0000-0000-000000000000');
  await app.close();
  const other = await setup({ social_profile: () => profile(friendCard) });
  await other.call('GET', '/v1/social/users/bob?as=public');
  assert.ok(other.calls.filter((c) => c.fn === 'social_profile').every((c) => c.args.viewer === ME), "someone else's profile is always read as you");
  await other.app.close();
});

test('leaderboard ranks by sessions or by volume', async () => {
  const day = new Date().toISOString();
  const w = (kg: number) => ({ startedAt: day, endedAt: day, exercises: [{ metrics: ['load', 'reps'], sets: [{ type: 'main', values: { load: kg, reps: 1 }, doneAt: day }] }] });
  const raw = [
    { user: { ...friendCard, id: ME, username: 'me', relationship: 'self' }, workouts: [w(10), w(10)] },
    { user: friendCard, workouts: [w(200)] },
  ];
  const { app, call } = await setup({ social_leaderboard: () => raw });
  const order = async (by: string) => leaderboardResponseSchema.parse((await call('GET', `/v1/social/leaderboard?by=${by}`)).json()).rows.map((r) => r.user.username);
  assert.deepEqual(await order('sessions'), ['me', 'bob']);
  assert.deepEqual(await order('volume'), ['bob', 'me']);
  await app.close();
});

test("cheers: anyone who sees the post lists who cheered; only the owner removes one", async () => {
  const { app, call, calls } = await setup({ social_cheerers: () => [friendCard], social_remove_cheer: () => true });
  const list = await call('GET', `/v1/social/items/workout.${FRIEND}.${W1}/cheers`);
  assert.equal(list.statusCode, 200);
  assert.deepEqual(list.json().users.map((u: { username: string }) => u.username), ['bob']);
  assert.equal((await call('DELETE', `/v1/social/items/workout.${FRIEND}.${W1}/cheers/${FRIEND}`)).statusCode, 404, "not the caller's post");
  assert.equal((await call('DELETE', `/v1/social/items/workout.${ME}.${W1}/cheers/${FRIEND}`)).statusCode, 200);
  assert.deepEqual(calls.find((c) => c.fn === 'social_remove_cheer')!.args, { viewer: ME, item_kind: 'workout', item: W1, cheerer: FRIEND });
  await app.close();
});
