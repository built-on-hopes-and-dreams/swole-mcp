// A full backup of the hosted database before the migration that sets the old app aside
// (20261219000000_archive_old_app.sql), into a private bucket of the same project, read back and
// checked. Once that migration is in, there is nothing left to do here. Never an Actions artifact, a log or the repo: it holds
// people's sign-in accounts. Only the project's owner (dashboard, CLI login, secret key) can read the
// bucket: it isn't public, and no storage policy names it.
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { run } from './lib.mjs';
import { execute, query } from './supabase.mjs';

export const BACKUP_BUCKET = 'database-backups';

/** Rows per table (`schema.table`) in a `--data-only --use-copy` dump. */
export function copyCounts(sql) {
  const counts = new Map();
  let table = null;
  for (const line of sql.split('\n')) {
    if (table === null) {
      const m = /^COPY "?([^".\s]+)"?\."?([^".\s]+)"? .*FROM stdin;$/.exec(line);
      if (m) counts.set((table = `${m[1]}.${m[2]}`), 0);
    } else if (line === '\\.') table = null;
    else counts.set(table, counts.get(table) + 1);
  }
  if (table !== null) throw new Error(`The backup ends in the middle of ${table}.`);
  return counts;
}

/** Throws unless the dump has every row the database counts, table by table. */
export function checkCounts(dumped, live) {
  const wrong = live.filter(({ table, rows }) => dumped.get(table) !== Number(rows)).map((x) => x.table);
  if (!live.length) throw new Error('The database lists no tables to back up.');
  if (wrong.length) throw new Error(`The backup doesn't match the database for ${wrong.join(', ')}. Nothing was changed; run the deploy again.`);
}

/** Every table of the app (the old one in public, today's in app), and the sign-in accounts, with its row count (one statement). */
const LIVE_COUNTS = `select n.nspname || '.' || c.relname as "table",
  (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', n.nspname, c.relname), false, true, '')))[1]::text as rows
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind = 'r' and (n.nspname in ('public', 'app') or (n.nspname = 'auth' and c.relname = 'users'))
  and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')`;

const sha = (b) => createHash('sha256').update(b).digest('hex');

/** The migration that sets the old app aside, and the first of today's app. */
export const ARCHIVE_VERSION = '20261219000000';
/**
 * Migrations a backup is made before, each with its backup's name: every one that moves or drops what people have entered (a new
 * one that does is added here), and one that replaces what deletes it (workout media: the account's deletion and its files).
 */
export const REWRITES = [
  { version: ARCHIVE_VERSION, label: 'before-relational' },
  { version: '20261225100000', label: 'before-body-measurements' },
  { version: '20261227130000', label: 'before-workout-media' },
];

/** The backup to make before this deploy's migrations: the first rewrite the database hasn't had, while there are tables to lose. */
export const dueBackup = (versions, tables) => (tables > 0 ? (REWRITES.find((r) => !versions.some((v) => v >= r.version))?.label ?? null) : null);

/** Backs up when it is due; throws, and so stops the deploy before any migration, when it can't. */
export function backUpIfDue() {
  const [{ has_history: has }] = query(`select to_regclass('supabase_migrations.schema_migrations') is not null as has_history`);
  const versions = has ? query('select version from supabase_migrations.schema_migrations').map((r) => r.version) : [];
  const [{ tables }] = query(`select count(*) as tables from pg_tables where schemaname in ('public', 'app')`);
  const label = dueBackup(versions, Number(tables));
  if (label) backUp(label);
  else console.log('No backup is due: no migration to come needs one.');
}

function backUp(label) {
  // In git-ignored node_modules, by a relative path: the CLI reads a Windows drive letter as a remote scheme.
  mkdirSync('node_modules/.cache', { recursive: true });
  const dir = mkdtempSync('node_modules/.cache/swole-backup-').replaceAll('\\', '/');
  const cp = (from, to, more = '') => run(`npx supabase storage cp "${from}" "${to}" ${more} --remote --experimental --yes`);
  try {
    execute(`insert into storage.buckets (id, name, public) values ('${BACKUP_BUCKET}', '${BACKUP_BUCKET}', false) on conflict (id) do nothing`);
    const [bucket] = query(`select public, (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'
      and coalesce(qual, '') || coalesce(with_check, '') not like '%bucket_id%') as open_policies from storage.buckets where id = '${BACKUP_BUCKET}'`);
    if (bucket?.public !== false || Number(bucket.open_policies) !== 0) throw new Error(`The bucket ${BACKUP_BUCKET} could be read by others. Nothing was changed.`);

    run(`npx supabase db dump --remote -f "${dir}/schema.sql"`);
    run(`npx supabase db dump --remote --data-only --use-copy -f "${dir}/data.sql"`);
    checkCounts(copyCounts(readFileSync(`${dir}/data.sql`, 'utf8')), query(LIVE_COUNTS));
    if (!/create table/i.test(readFileSync(`${dir}/schema.sql`, 'utf8'))) throw new Error('The schema backup has no tables. Nothing was changed.');

    const folder = `${label}-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    for (const name of ['schema.sql', 'data.sql']) {
      const plain = readFileSync(`${dir}/${name}`);
      const packed = `${dir}/${name}.gz`;
      const back = `${dir}/back-${name}.gz`;
      writeFileSync(packed, gzipSync(plain));
      const remote = `ss:///${BACKUP_BUCKET}/${folder}/${name}.gz`;
      cp(packed, remote, '--content-type application/gzip');
      cp(remote, back);
      if (sha(gunzipSync(readFileSync(back))) !== sha(plain)) throw new Error(`${name} came back different from the bucket. Nothing was changed.`);
    }
    console.log(`Backup saved and read back: bucket ${BACKUP_BUCKET}, folder ${folder}.`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
