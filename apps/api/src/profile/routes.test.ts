import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { meResponseSchema } from '@swole/shared';
import { buildApp } from '../app.js';
import { supabaseTokenVerifier } from '../auth/verify.js';
import { StoreError, type ProfileRow, type ProfileStore } from './store.js';

const SUPABASE_URL = 'https://example.supabase.co';
const USER_ID = '7d8f1a52-3c3e-4b8a-9a40-2f8f0c1d2e3f';

const emptyRow = (): ProfileRow => ({
  username: null, display_name: 'From Google', avatar_path: null, provider_avatar_url: 'https://g/pic.jpg',
  birth_date: null, sex: null, stature_m: null, body_mass_kg: null, units: null, onboarded_at: null,
  created_at: '2026-12-12T00:00:00.000Z',
});

/** In-memory store with the DB's username rules, so route logic is tested without Postgres. */
function memoryStore(row: ProfileRow, taken = new Set(['taken'])) {
  const removed: string[] = [];
  const store: ProfileStore = {
    load: async () => ({ ...row }),
    update: async (_t, _id, patch) => {
      if (patch.username && taken.has(patch.username)) throw new StoreError('username_taken', 'That username is taken');
      Object.assign(row, patch);
      return { ...row };
    },
    usernameAvailable: async (_t, u) => !taken.has(u),
    removeAvatar: async (_t, p) => void removed.push(p),
    avatarUrl: (p) => `${SUPABASE_URL}/storage/v1/object/public/avatars/${p}`,
  };
  return { store, row, removed };
}

async function setup(row = emptyRow()) {
  const { publicKey, privateKey } = await generateKeyPair('ES256');
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256' }] });
  const sign = (issuer = `${SUPABASE_URL}/auth/v1`, exp = '1h') =>
    new SignJWT({ email: 'a@b.co', role: 'authenticated', app_metadata: { providers: ['email'] } })
      .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
      .setSubject(USER_ID).setIssuer(issuer).setAudience('authenticated').setIssuedAt().setExpirationTime(exp)
      .sign(privateKey);
  const mem = memoryStore(row);
  const app = buildApp({ verifyToken: supabaseTokenVerifier(SUPABASE_URL, jwks), profiles: mem.store });
  const token = await sign();
  const call = (method: 'GET' | 'PATCH', url: string, payload?: object) =>
    app.inject({ method, url, payload, headers: { authorization: `Bearer ${token}` } });
  return { app, sign, call, ...mem };
}

const body = { units: { system: 'metric' as const, custom: {} }, birthDate: '1995-04-02', sex: 'male' as const, statureM: 1.8, bodyMassKg: 80 };

test('401 without / with bad token', async () => {
  const { app, sign } = await setup();
  assert.equal((await app.inject({ method: 'GET', url: '/me' })).statusCode, 401);
  for (const t of [await sign('https://evil.example/auth/v1'), await sign(undefined, '-1m')]) {
    assert.equal((await app.inject({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${t}` } })).statusCode, 401);
  }
  await app.close();
});

test('GET /me: new user is not onboarded, provider picture is the fallback', async () => {
  const { app, call } = await setup();
  const me = meResponseSchema.parse((await call('GET', '/me')).json());
  assert.equal(me.id, USER_ID);
  assert.equal(me.profile.onboardedAt, null);
  assert.equal(me.profile.avatarUrl, 'https://g/pic.jpg');
  await app.close();
});

test('username: normalized, then locked; taken → 409', async () => {
  const { app, call } = await setup();
  assert.equal((await call('PATCH', '/me/profile', { username: 'taken' })).json().code, 'username_taken');
  const ok = await call('PATCH', '/me/profile', { username: ' Iron_Mike ', displayName: '  Mike   T ' });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.json().profile.username, 'iron_mike');
  assert.equal(ok.json().profile.displayName, 'Mike T');
  // same value again is an idempotent retry, a different one is refused
  assert.equal((await call('PATCH', '/me/profile', { username: 'iron_mike' })).statusCode, 200);
  const locked = await call('PATCH', '/me/profile', { username: 'someone_else' });
  assert.equal(locked.statusCode, 409);
  assert.equal(locked.json().code, 'username_locked');
  await app.close();
});

test('validation: unknown fields, bad ranges, foreign avatar paths → 400', async () => {
  const { app, call } = await setup();
  for (const p of [{ email: 'x@y.z' }, { statureM: 9 }, { birthDate: '2020-01-01' }, { avatarPath: 'someone/x.jpg' }, {}]) {
    assert.equal((await call('PATCH', '/me/profile', p)).statusCode, 400, JSON.stringify(p));
  }
  await app.close();
});

test('completeOnboarding requires every field, then stamps once', async () => {
  const { app, call } = await setup();
  const early = await call('PATCH', '/me/profile', { username: 'lifter', completeOnboarding: true });
  assert.equal(early.json().code, 'profile_incomplete');
  const done = await call('PATCH', '/me/profile', { ...body, username: 'lifter', completeOnboarding: true });
  assert.equal(done.statusCode, 200);
  const stamped = done.json().profile.onboardedAt;
  assert.ok(stamped);
  const again = await call('PATCH', '/me/profile', { completeOnboarding: true });
  assert.equal(again.json().profile.onboardedAt, stamped);
  await app.close();
});

test('replacing the picture removes the old file', async () => {
  const { app, call, removed } = await setup({ ...emptyRow(), avatar_path: `${USER_ID}/old.jpg` });
  const res = await call('PATCH', '/me/profile', { avatarPath: `${USER_ID}/new.jpg` });
  assert.equal(res.json().profile.avatarUrl, `${SUPABASE_URL}/storage/v1/object/public/avatars/${USER_ID}/new.jpg`);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(removed, [`${USER_ID}/old.jpg`]);
  await app.close();
});

test('GET /usernames/:u', async () => {
  const { app, call } = await setup();
  assert.deepEqual((await call('GET', '/usernames/Taken')).json(), { username: 'taken', available: false, reason: 'taken' });
  assert.equal((await call('GET', '/usernames/free_one')).json().available, true);
  assert.equal((await call('GET', '/usernames/1bad')).json().reason, 'invalid');
  await app.close();
});
