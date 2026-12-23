// The linked Supabase project, through its CLI (SUPABASE_ACCESS_TOKEN; SUPABASE_DB_PASSWORD for dumps and pushes).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { out, run } from './lib.mjs';

const yes = () => ({ env: { ...process.env, SUPABASE_YES: '1' } });
const POOLER_FILE = 'supabase/.temp/pooler-url';

/** One read of Supabase's Management API. A refusal says what the token lacks, in Supabase's words; never what else it answered. */
export async function management(ref, path, fetchFn = fetch) {
  const res = await fetchFn(`https://api.supabase.com/v1/projects/${ref}/${path}`, { headers: { authorization: `Bearer ${process.env.SUPABASE_ACCESS_TOKEN}` } });
  if (res.ok) {
    return res.json().catch(() => {
      throw new Error('Supabase answered with something that is not JSON'); // the parser's own error would quote it
    });
  }
  const { message } = await res.json().catch(() => ({}));
  throw Object.assign(new Error(`Supabase answered HTTP ${res.status}${typeof message === 'string' ? ` (${message.slice(0, 200)})` : ''}`), { status: res.status });
}

/** The session pooler's URL, no password in it, from Supabase's list of a project's poolers. */
export function sessionPooler(poolers) {
  const url = poolers.find((p) => p.database_type === 'PRIMARY')?.connection_string;
  if (!url) throw new Error('Supabase lists no connection pooler for the main database');
  const u = new URL(url.replace(':[YOUR-PASSWORD]', ''));
  u.port = '5432';
  return u.href;
}

/**
 * Links the project and resolves with its session pooler URL. `supabase link` says it finished even when it
 * couldn't read the pooler, so then it is asked for here: that saves what every later command needs, or says why not.
 */
export async function link(ref) {
  run(`npx supabase link --project-ref ${ref}`);
  if (!existsSync(POOLER_FILE)) {
    const poolers = await management(ref, 'config/database/pooler').catch((e) => {
      throw new Error(`the connection pooler's address can't be read: ${e.message}`);
    });
    writeFileSync(POOLER_FILE, sessionPooler(poolers));
  }
  return readFileSync(POOLER_FILE, 'utf8').trim();
}

/** What the pipeline reads through the token, by the permission each needs (as `supabase <command> --help` lists them). */
const READS = {
  'connection pooling': 'config/database/pooler',
  'database config': 'config/database/postgres',
  'database SSL config': 'ssl-enforcement',
  'database network restrictions': 'network-restrictions',
  'auth config': 'config/auth',
  'data API config': 'postgrest',
  'realtime config': 'config/realtime',
  'storage config': 'config/storage',
  'API keys and their secrets': 'api-keys?reveal=true',
  'infrastructure add-ons': 'billing/addons',
};

/** Reads each of them once, and throws one error naming all the token may not read. Any other failure says nothing about the token: it is only logged. */
export async function checkReads(ref, fetchFn = fetch, log = console.log) {
  const refused = [];
  await Promise.all(
    Object.entries(READS).map(([name, path]) =>
      management(ref, path, fetchFn).catch((e) => ([401, 403].includes(e.status) ? refused.push(`${name}: ${e.message}`) : log(`Supabase ${name}: not checked, ${e.message}.`))),
    ),
  );
  if (refused.length) throw new Error(`the token works, but can't read ${refused.sort().join('; ')}`);
}

/** The rows of `supabase db query --output-format json`, in either of its shapes. */
export function rowsOf(json) {
  const v = JSON.parse(json);
  const rows = Array.isArray(v) ? v : v.rows;
  if (!Array.isArray(rows)) throw new Error('The database query answered with no rows.');
  return rows;
}

/** One SQL statement as the database's owner, its rows back. Sent on stdin, never on a command line. */
export const query = (sql) => rowsOf(out('npx supabase db query --remote --output-format json', { ...yes(), input: sql, stdio: ['pipe', 'pipe', 'inherit'] }));

/** One SQL statement with nothing to read back (a DO block, ALTER ROLE). */
export const execute = (sql) => void out('npx supabase db query --remote', { ...yes(), input: sql, stdio: ['pipe', 'pipe', 'inherit'] });

/** Applies the migrations and seeds the project doesn't have yet. */
export const push = () => run('npx supabase db push --remote --include-seed', yes());
