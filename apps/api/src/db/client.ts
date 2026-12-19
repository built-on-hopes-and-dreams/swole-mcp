// The API's database connection (build spec §4): postgres.js as the login role `swole_api` (no
// BYPASSRLS) on DATABASE_URL, through Supabase's pooler in transaction mode, so no prepared
// statements. Every unit of work is one transaction that first calls sync.begin; settings are
// transaction-local, which the pooler allows.
import postgres, { type Sql } from 'postgres';

export type Db = Sql;

export function connect(url: string, opts: { path?: string; user?: string } = {}): Db {
  return opts.path
    ? postgres({ path: opts.path, user: opts.user ?? 'swole_api', database: 'postgres', prepare: false, idle_timeout: 20, onnotice: () => {} })
    : postgres(url, { prepare: false, idle_timeout: 20, onnotice: () => {} });
}

/** The pool for DATABASE_URL, made on first use (routes that never touch the database never connect). */
let pool: Db | null = null;
export function database(url: string): Db {
  if (!url) throw new Error('DATABASE_URL is not set');
  pool ??= connect(url);
  return pool;
}
