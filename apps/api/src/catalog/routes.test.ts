// GET /v1/catalog/exercises (ADR 0051) against a throwaway Postgres with the baseline and the shipped
// catalogue seed, read through postgres.js as swole_api. Skips without Postgres binaries.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { exerciseReleaseSchema } from '@swole/shared';
import { buildApp } from '../app.js';
import { supabaseTokenVerifier } from '../auth/verify.js';
import { connect, type Db } from '../db/client.js';
import { PG_BIN, startPg, type Pg } from '../db/pg-harness.js';
import { pgCatalogStore } from './store.js';

const SUPABASE_URL = 'https://example.supabase.co';
const USER = '7d8f1a52-3c3e-4b8a-9a40-2f8f0c1d2e3f';

describe('GET /v1/catalog/:domain', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let pg: Pg;
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  let token: string;
  const get = (url: string, auth = true) => app.inject({ method: 'GET', url, headers: auth ? { authorization: `Bearer ${token}` } : {} });

  before(async () => {
    pg = await startPg();
    pg.sql(`insert into auth.users (id) values ('${USER}');`);
    db = connect('', { path: `${pg.host}/.s.PGSQL.5432` });
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256' }] });
    token = await new SignJWT({ role: 'authenticated' })
      .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
      .setSubject(USER).setIssuer(`${SUPABASE_URL}/auth/v1`).setAudience('authenticated').setIssuedAt().setExpirationTime('1h')
      .sign(privateKey);
    app = buildApp({ verifyToken: supabaseTokenVerifier(SUPABASE_URL, jwks), catalog: pgCatalogStore(() => db) });
  });
  after(async () => {
    await app?.close();
    await db?.end();
    await pg?.stop();
  });

  test('a first release sends every catalogue exercise with all its rows, through the row codecs', async () => {
    const res = await get('/v1/catalog/exercises');
    assert.equal(res.statusCode, 200);
    const body = exerciseReleaseSchema.parse(res.json());
    const count = (t: string) => Number(pg.sql(`select count(*) from app.${t} where owner_id = '00000000-0000-0000-0000-0000000000ca';`));
    assert.equal(body.rev, Number(pg.sql(`select max(rev) from app.catalog_releases where domain = 'exercises';`)));
    for (const [t, rows] of Object.entries(body.tables)) assert.equal(rows.length, count(t), t);
    assert.ok(body.tables.exercises.length > 800);
    const v = body.tables.exercise_search_vectors[0]!;
    assert.match(v.data, /^[A-Za-z0-9+/]+=*$/, 'bytea travels as base64');
  });

  test('a phone at the newest release gets nothing; a bad release number or domain is refused', async () => {
    const rev = Number(pg.sql(`select max(rev) from app.catalog_releases where domain = 'exercises';`));
    const body = exerciseReleaseSchema.parse((await get(`/v1/catalog/exercises?since=${rev}`)).json());
    assert.deepEqual(Object.values(body.tables).map((r) => r.length), [0, 0, 0, 0, 0, 0, 0, 0]);
    for (const bad of ['-1', 'abc', '1.5']) assert.equal((await get(`/v1/catalog/exercises?since=${bad}`)).statusCode, 400);
    assert.equal((await get('/v1/catalog/recipes')).statusCode, 404);
    assert.equal((await get('/v1/catalog/exercises', false)).statusCode, 401);
  });
});
