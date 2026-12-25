// Who the server says a caller is (ADR 0072): a bad token is a 401; not being able to tell is a 503, because
// the phone would take a 401 for something about its session.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { SignJWT, createLocalJWKSet, errors, exportJWK, generateKeyPair, type JWTVerifyGetKey } from 'jose';
import { SIGN_IN_UNCHECKED } from '@swole/shared';
import { protectedScope } from './plugin.js';
import { KeysUnavailable, supabaseTokenVerifier } from './verify.js';

const URL_ = 'https://project.test';
const { publicKey, privateKey } = await generateKeyPair('ES256');
const good = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'k', alg: 'ES256' }] });
const token = (kid = 'k', exp = '1h') => new SignJWT({}).setProtectedHeader({ alg: 'ES256', kid }).setSubject('me').setIssuer(`${URL_}/auth/v1`).setAudience('authenticated').setIssuedAt().setExpirationTime(exp).sign(privateKey);
/** The project's keys, failing the first `times` fetches with `e`. */
const failing = (times: number, e: () => Error) => {
  let tries = 0;
  const keys: JWTVerifyGetKey = async (h, t) => {
    if (tries++ < times) throw e();
    return good(h, t);
  };
  return { keys, tries: () => tries };
};
const call = async (keys: JWTVerifyGetKey, bearer: string) => {
  const app = Fastify();
  await app.register(protectedScope(supabaseTokenVerifier(URL_, keys), async (s) => void s.get('/me', async (req) => ({ me: req.auth.claims.sub }))));
  return app.inject({ url: '/me', headers: { authorization: `Bearer ${bearer}` } });
};
const DOWN: [string, () => Error][] = [
  ['no network yet', () => new TypeError('fetch failed')],
  ['the keys took too long', () => new errors.JWKSTimeout()],
  ['the keys answered an error', () => new errors.JOSEError('Expected 200 OK from the JSON Web Key Set HTTP response')],
];

for (const [name, e] of DOWN)
  test(`${name}: 503, never 401; one failed fetch is tried again within the call`, async () => {
    const r = await call(failing(Infinity, e).keys, await token());
    assert.equal(r.statusCode, 503);
    assert.equal(r.json().code, SIGN_IN_UNCHECKED);
    const once = failing(1, e);
    assert.equal((await call(once.keys, await token())).statusCode, 200);
    assert.equal(once.tries(), 2);
  });

test('a token that is no good is a 401: expired, unknown key, wrong signature, not a token', async () => {
  const expired = await token('k', '-1h');
  const signed = await token();
  for (const t of [expired, await token('other'), `${signed.slice(0, -6)}AAAAAA`, 'junk']) assert.equal((await call(good, t)).statusCode, 401, t);
  await assert.rejects(supabaseTokenVerifier(URL_, good)(expired), (e: unknown) => !(e instanceof KeysUnavailable));
});
