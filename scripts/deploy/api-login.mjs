// The API's own database login (role swole_api, ADR 0048). Its password is made here and lives only in
// Render's DATABASE_URL: the database gets a SCRAM verifier, never the plain text, and nobody types it.
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { mask } from './lib.mjs';
import { execute } from './supabase.mjs';

/** The transaction-mode port of Supabase's pooler, which the API uses (ADR 0048). */
export const POOLER_TRANSACTION_PORT = '6543';
/** PostgreSQL's own SCRAM-SHA-256 iteration count. */
export const SCRAM_ITERATIONS = 4096;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** PostgreSQL's SCRAM-SHA-256 verifier for a password, so the plain text never reaches the server. */
export function scramVerifier(password, salt = randomBytes(16)) {
  const salted = pbkdf2Sync(password.normalize('NFKC'), salt, SCRAM_ITERATIONS, 32, 'sha256');
  const clientKey = createHmac('sha256', salted).update('Client Key').digest();
  const storedKey = createHash('sha256').update(clientKey).digest();
  const serverKey = createHmac('sha256', salted).update('Server Key').digest();
  return `SCRAM-SHA-256$${SCRAM_ITERATIONS}:${salt.toString('base64')}$${storedKey.toString('base64')}:${serverKey.toString('base64')}`;
}

/** The API's DATABASE_URL from the session pooler URL `supabase link` saves. */
export function apiDatabaseUrl(poolerUrl, ref, password) {
  const u = new URL(poolerUrl);
  u.username = `swole_api.${ref}`;
  u.password = password;
  u.port = POOLER_TRANSACTION_PORT;
  u.pathname = '/postgres';
  u.search = '?sslmode=require'; // postgres.js talks in the clear unless told
  return u.toString();
}

/** Why the API couldn't sign in with this URL now, or null when it could. */
export async function signInError(url) {
  const sql = postgres(url, { max: 1, prepare: false, connect_timeout: 15, onnotice: () => {} });
  try {
    await sql`select 1`;
    return null;
  } catch (e) {
    return { code: e.code ?? 'none', message: e.message };
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** Same login, host and port, whatever the password. */
const samePlace = (a, b) => {
  const strip = (s) => Object.assign(new URL(s), { password: '' }).toString();
  return strip(a) === strip(b);
};

/** What Postgres and Supabase's pooler answer to a wrong login or password. Anything else (no network, a pooler that is down) says nothing about the password. */
const REFUSED = ['28P01', '28000', 'XX000'];

/** `current` when it is right and works, else a new password's URL, tried before anything uses it. */
export async function workingDatabaseUrl({ current, poolerUrl, ref, waits = [2, 5, 10, 20, 40] }) {
  if (current && URL.canParse(current) && samePlace(current, apiDatabaseUrl(poolerUrl, ref, ''))) {
    const error = await signInError(current);
    if (!error) return current;
    if (!REFUSED.includes(error.code)) throw new Error(`Couldn't reach the database as the API: ${error.code} ${error.message}`);
  }
  const password = randomBytes(24).toString('base64url');
  mask(password);
  execute(`alter role swole_api password '${scramVerifier(password)}'`);
  const url = apiDatabaseUrl(poolerUrl, ref, password);
  // The pooler can take a moment to see a new password. Fewer tries, further apart: Supabase blocks an address that is refused too often.
  let error;
  for (const s of waits) {
    await sleep(s * 1000);
    error = await signInError(url);
    if (!error) return url;
  }
  throw new Error(`The API can't sign in to the database with its new password: ${error.code} ${error.message}`);
}
