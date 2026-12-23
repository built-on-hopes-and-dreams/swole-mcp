// The linked Supabase project, through its CLI (SUPABASE_ACCESS_TOKEN; SUPABASE_DB_PASSWORD for dumps and pushes).
import { existsSync, readFileSync } from 'node:fs';
import { out, run } from './lib.mjs';

const yes = () => ({ env: { ...process.env, SUPABASE_YES: '1' } });
const POOLER_FILE = 'supabase/.temp/pooler-url';

/** Links the project and resolves with its session pooler URL (no password in it). */
export function link(ref) {
  run(`npx supabase link --project-ref ${ref}`);
  if (!existsSync(POOLER_FILE)) throw new Error(`${POOLER_FILE} is missing after supabase link; nothing was changed.`);
  return readFileSync(POOLER_FILE, 'utf8').trim();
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
