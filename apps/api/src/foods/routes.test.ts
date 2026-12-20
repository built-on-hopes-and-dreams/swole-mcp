// POST /v1/foods/reports (D-13) and GET /v1/catalog/foods against a throwaway Postgres with the
// baseline and the shipped food seed, as swole_api. Skips without Postgres binaries.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { foodReleaseSchema } from '@swole/shared';
import { buildApp } from '../app.js';
import { supabaseTokenVerifier } from '../auth/verify.js';
import { pgCatalogStore } from '../catalog/store.js';
import { connect, type Db } from '../db/client.js';
import { PG_BIN, startPg, type Pg } from '../db/pg-harness.js';

const SUPABASE_URL = 'https://example.supabase.co';
const USER = '7d8f1a52-3c3e-4b8a-9a40-2f8f0c1d2e40';

describe('food routes', { skip: PG_BIN ? false : 'no Postgres binaries (set PG_BIN)' }, () => {
  let pg: Pg;
  let db: Db;
  let app: ReturnType<typeof buildApp>;
  let token: string;
  const auth = () => ({ authorization: `Bearer ${token}` });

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
    app = buildApp({ verifyToken: supabaseTokenVerifier(SUPABASE_URL, jwks), catalog: pgCatalogStore(() => db), db: () => db });
  });
  after(async () => {
    await app?.close();
    await db?.end();
    await pg?.stop();
  });

  test('a report of a catalogue food revision is stored for review; an unknown revision or a bad body is refused', async () => {
    const post = (body: unknown) => app.inject({ method: 'POST', url: '/v1/foods/reports', headers: auth(), payload: body as object });
    // The current revision of the shipped roti, whatever release the seed is on.
    const revision = Number(pg.sql(`select max(revision) from app.food_revisions where food_id = 'f-in-roti';`));
    const ok = await post({ foodId: 'f-in-roti', revision, nutrientId: 'protein_g', valueSeen: 9, valueExpected: 11, note: 'label says 11' });
    assert.equal(ok.statusCode, 201, ok.body);
    assert.equal(pg.sql(`select food_id || ':' || nutrient_id || ':' || value_expected || ':' || status from app.food_reports where owner_id = '${USER}';`), 'f-in-roti:protein_g:11:open');
    assert.equal((await post({ foodId: 'f-in-roti', revision: 99 })).statusCode, 404);
    assert.equal((await post({ foodId: 'f-in-roti', revision, nutrientId: 'unobtainium' })).statusCode, 400);
    assert.equal((await app.inject({ method: 'POST', url: '/v1/foods/reports', payload: { foodId: 'f-in-roti', revision } })).statusCode, 401);
  });

  test('GET /v1/catalog/foods sends a changed food with its revisions, recipe, portions and aliases', async () => {
    const rev = Number(pg.sql(`select max(rev) from app.catalog_releases where domain = 'foods';`));
    // A phone one release behind for one food: mark it changed in a newer release.
    pg.sql(`begin; select set_config('swole.purging', 'on', true);
      insert into app.catalog_releases (domain, rev) values ('foods', ${rev + 1});
      update app.foods set catalog_rev = ${rev + 1} where id = 'f-in-dal-tadka'; commit;`);
    const res = await app.inject({ method: 'GET', url: `/v1/catalog/foods?since=${rev}`, headers: auth() });
    assert.equal(res.statusCode, 200);
    const body = foodReleaseSchema.parse(res.json());
    assert.deepEqual(body.tables.foods.map((f) => f.id), ['f-in-dal-tadka']);
    assert.ok(body.tables.recipe_ingredients.length > 3);
    assert.ok(body.tables.food_portions.length >= 1);
    assert.ok(body.tables.food_aliases.length >= 1);
  });
});
