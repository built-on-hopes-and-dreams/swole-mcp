// What the server answered to the newest saves (.github/workflows/recent-saves.yml, run by hand): it
// only reads, in a read-only transaction. The repo's logs are public, so a line holds the command's
// name, its status, whether it has a change number, when, and a refusal's type; never what was saved,
// an id, or the refusal's own words, which can quote a value.
import postgres from 'postgres';
import { pathToFileURL } from 'node:url';
import { need, printOnlyMessages } from './lib.mjs';
import { readSettings } from './settings.mjs';
import { link } from './supabase.mjs';

/** A name as our code and schema write them; anything else (free text a client sent) is not printed. */
const name = (v) => (typeof v === 'string' && /^[a-z][A-Za-z0-9_]{0,62}$/.test(v) ? v : '?');
const time = (v) => new Date(v).toISOString().slice(0, 19);

/** One save as a public line. */
export function line(r) {
  const why = ['code', 'reason', 'constraint'].filter((k) => r[k] != null).map((k) => `${k}=${name(r[k])}`);
  return [time(r.committed_at), `issued ${time(r.issued_at)}`, name(r.command), name(r.status), r.numbered ? 'has a change number' : 'no change number', ...why].join('  ');
}

export const readRecent = (sql, n = 20) =>
  sql.begin('read only', (tx) => tx`
    select command, status, seq is not null as numbered, issued_at, committed_at,
           error ->> 'error' as code, error -> 'detail' ->> 'reason' as reason, error -> 'detail' ->> 'constraint' as constraint
    from sync.change_sets order by committed_at desc limit ${n}`);

async function main() {
  need('SUPABASE_ACCESS_TOKEN', 'SUPABASE_DB_PASSWORD');
  const { hostname, port, username } = new URL(await link(readSettings().ref));
  const sql = postgres({ host: hostname, port: Number(port), username, password: process.env.SUPABASE_DB_PASSWORD, database: 'postgres', ssl: 'require', max: 1, prepare: false, connect_timeout: 15 });
  try {
    const rows = await readRecent(sql);
    console.log(rows.length ? rows.map(line).join('\n') : 'No saves yet.');
  } finally {
    await sql.end({ timeout: 5 });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  printOnlyMessages();
  await main();
}
