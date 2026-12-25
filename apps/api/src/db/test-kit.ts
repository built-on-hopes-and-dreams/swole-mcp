// Shared set-up for API tests on the harness Postgres: the baseline and seeds applied, a postgres.js
// pool as swole_api (as the API connects), signed-up users, and tokens the app accepts.
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { supabaseTokenVerifier, type TokenVerifier } from '../auth/verify.js';
import { connect, type Db } from './client.js';
import { startPg, type Pg } from './pg-harness.js';
import { signUp } from './sql-fixtures.js';

export const SUPABASE_URL = 'https://example.supabase.co';

export interface Kit {
  pg: Pg;
  db: Db;
  verify: TokenVerifier;
  /** A token for the user's own app, or for an agent (OAuth client id). */
  token(user: string, o?: { clientId?: string; email?: string }): Promise<string>;
  stop(): Promise<void>;
}

/** `pg`: a database the test built itself (one migrated with rows in it). */
export async function startKit(users: string[] = [], pg?: Pg): Promise<Kit> {
  pg ??= await startPg();
  if (users.length) pg.sql(signUp(...users));
  const db = connect('', { path: `${pg.host}/.s.PGSQL.5432` });
  const { publicKey, privateKey } = await generateKeyPair('ES256');
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256' }] });
  return {
    pg,
    db,
    verify: supabaseTokenVerifier(SUPABASE_URL, jwks),
    token: (user, o = {}) =>
      new SignJWT({ role: 'authenticated', email: o.email ?? 'a@b.co', app_metadata: { providers: ['email'] }, ...(o.clientId ? { client_id: o.clientId } : {}) })
        .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
        .setSubject(user)
        .setIssuer(`${SUPABASE_URL}/auth/v1`)
        .setAudience('authenticated')
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(privateKey),
    async stop() {
      await db.end();
      await pg!.stop();
    },
  };
}
