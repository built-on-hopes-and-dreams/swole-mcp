// One-time move of the hosted database from the 12 old migrations to the single baseline
// (supabase/migrations/20261220000000_baseline.sql, ADR 0047). Run once from the laptop, then
// deploy as usual (`npm run deploy`), or as part of the first deploy from a phone (phone.mjs). A
// plain `db push` can't do this: the hosted migration history names migrations this branch no longer has.
//
//   npm run deploy:cutover -- --yes-replace-hosted-schema
//
// Safe to run again after it was cut off: once the history holds only the baseline, nothing is backed
// up or dropped any more (steps 1 and 2, and the history repair, are skipped), and the rest finishes.
// Before that, everything runs from the start; an earlier backup folder is never written over.
//
// Needs .env.deploy (SUPABASE_PROJECT_ID, SUPABASE_DB_PASSWORD), `npx supabase login` (or
// SUPABASE_ACCESS_TOKEN) and Docker running (`supabase db dump` runs pg_dump in a container).
//
// 1. Backs up the hosted database (schema, and data including sign-in accounts) to
//    ~/swole-backups/<project>-<time>/, outside the repo.
// 2. In one statement (all or nothing): drops every object of the old app (all of `public` that no extension owns),
//    the old storage and realtime policies and auth trigger, and the swole_api role if a failed run
//    left it. Sign-in accounts (auth.users) and storage files are not touched. No `db reset`: the
//    CLI's remote reset empties the auth tables.
// 3. Marks the old migrations reverted in the history and pushes the baseline and the seeds; the
//    baseline gives each existing sign-in account an app account (§19), so everyone onboards again.
// 4. Checks the history holds only the baseline and every account has an app account.
// 5. Sets the API login's (swole_api) password as a SCRAM verifier, never the plain text, and writes
//    the API's DATABASE_URL to the backup folder for Render.
// 6. Copies exercise photos the bucket lacks (last: a photo source that is down must not hold back the rest).
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { need, out, run } from './lib.mjs';

export const CONFIRM_FLAG = '--yes-replace-hosted-schema';
export const BASELINE_VERSION = '20261220000000';
/** The migrations the hosted database has from before the baseline (commit 1c2de6f). */
export const OLD_VERSIONS = [
  '20261212171057', '20261212183545', '20261213100136', '20261213120000', '20261214072621', '20261214102919',
  '20261214135720', '20261214155654', '20261214155904', '20261215012640', '20261215130000', '20261217083700',
];
/** Policies the old migrations put on Supabase's own tables, which the baseline makes again or replaces. */
export const OLD_POLICIES = [
  ['storage.objects', 'avatars: read own folder'],
  ['storage.objects', 'avatars: upload to own folder'],
  ['storage.objects', 'avatars: update own folder'],
  ['storage.objects', 'avatars: delete own folder'],
  ['storage.objects', 'avatars: agents read only through the API'],
  ['storage.objects', 'avatars: agents upload only through the API'],
  ['storage.objects', 'avatars: agents change only through the API'],
  ['storage.objects', 'avatars: agents delete only through the API'],
  ['realtime.messages', 'live: own user topic only'],
];
/** The transaction-mode port of Supabase's pooler, which the API uses (ADR 0048). */
export const POOLER_TRANSACTION_PORT = '6543';
/** PostgreSQL's own SCRAM-SHA-256 iteration count. */
export const SCRAM_ITERATIONS = 4096;

const quoteIdent = (s) => `"${s.replaceAll('"', '""')}"`;

/** One statement, so all of it happens or none, whichever way the CLI sends it (some take one statement only). */
export function dropOldSql() {
  const policies = OLD_POLICIES.map(([table, name]) => `  drop policy if exists ${quoteIdent(name)} on ${table};`).join('\n');
  return `do $$
declare r record;
begin
${policies}
  -- Everything in public that no extension owns: the old app's tables, views, functions and types.
  -- The old sign-up trigger on auth.users goes with its function (cascade): dropping it by name
  -- needs to own auth.users, which our login doesn't.
  for r in select c.oid::regclass as obj, c.relkind from pg_class c
           where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p','v','m','f')
             and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e') loop
    execute format(case when r.relkind in ('v') then 'drop view if exists %s cascade'
                        when r.relkind = 'm' then 'drop materialized view if exists %s cascade'
                        when r.relkind = 'f' then 'drop foreign table if exists %s cascade'
                        else 'drop table if exists %s cascade' end, r.obj);
  end loop;
  for r in select p.oid::regprocedure as fn from pg_proc p
           where p.pronamespace = 'public'::regnamespace
             and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop
    execute format('drop routine if exists %s cascade', r.fn);
  end loop;
  for r in select t.oid::regtype as ty from pg_type t
           where t.typnamespace = 'public'::regnamespace and t.typtype in ('e','d','c') and t.typrelid = 0
             and not exists (select 1 from pg_depend d where d.objid = t.oid and d.deptype = 'e') loop
    execute format('drop type if exists %s cascade', r.ty);
  end loop;
  if exists (select 1 from pg_roles where rolname = 'swole_api') then
    execute 'drop owned by swole_api';
    execute 'drop role swole_api';
  end if;
end $$;`;
}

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
  const u = new URL(poolerUrl.trim());
  u.username = `swole_api.${ref}`;
  u.password = password;
  u.port = POOLER_TRANSACTION_PORT;
  u.pathname = '/postgres';
  u.search = '';
  return u.toString();
}

/** The one row of `supabase db query --output-format json`. */
export function oneRow(json) {
  const out = JSON.parse(json);
  const rows = Array.isArray(out) ? out : out.rows;
  if (!Array.isArray(rows) || rows.length !== 1) throw new Error(`Expected one row from the database, got: ${json.slice(0, 200)}`);
  return rows[0];
}

/** Whether the history holds only the baseline: the old schema is gone and must never be dropped again. */
export const isReplaced = (versions) => JSON.stringify(versions) === JSON.stringify([BASELINE_VERSION]);

/** Throws unless the history holds only the baseline and every sign-in account has an app account. */
export function checkResult(json) {
  const row = oneRow(json);
  const versions = row.versions;
  if (!isReplaced(versions)) throw new Error(`Migration history is ${JSON.stringify(versions)}, not only the baseline.`);
  const users = Number(row.users);
  const accounts = Number(row.accounts);
  if (accounts !== users) throw new Error(`${users} sign-in accounts but ${accounts} app accounts.`);
  return { users, accounts };
}

/** Reads as the database's owner: the read-only login's rights on the new tables aren't ours to rely on. */
const query = (sql, opts) => out(`npx supabase db query --remote --output-format json "${sql}"`, opts);

/** Copies the exercise photos the bucket lacks; running it again copies the rest. */
export const copyPhotos = () => run('npm run catalog:images -- --remote');

/**
 * Runs the move and resolves with the API's DATABASE_URL. `confirm` is awaited just before anything is
 * dropped, after every check that can fail early; it throws to stop. It isn't called when the hosted
 * database was already moved.
 */
export async function cutover({ confirm }) {
  need('SUPABASE_PROJECT_ID', 'SUPABASE_DB_PASSWORD');
  const ref = process.env.SUPABASE_PROJECT_ID;
  const yes = { env: { ...process.env, SUPABASE_YES: '1' } };

  run(`npx supabase link --project-ref ${ref}`);
  const poolerFile = 'supabase/.temp/pooler-url';
  if (!existsSync(poolerFile)) throw new Error(`${poolerFile} is missing after supabase link; nothing was changed.`);
  const poolerUrl = readFileSync(poolerFile, 'utf8');
  const { versions } = oneRow(query('select array_agg(version order by version) as versions from supabase_migrations.schema_migrations', yes));

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = join(homedir(), 'swole-backups', `${ref}-${stamp}`);
  mkdirSync(backup, { recursive: true, mode: 0o700 });
  if (isReplaced(versions)) {
    console.log('The hosted database already has the new schema: nothing is dropped, only the rest is finished.');
  } else {
    run(`npx supabase db dump --remote -f "${join(backup, 'schema.sql')}"`);
    run(`npx supabase db dump --remote --data-only --use-copy -f "${join(backup, 'data.sql')}"`);
    for (const f of ['schema.sql', 'data.sql']) if (statSync(join(backup, f)).size === 0) throw new Error(`The backup ${join(backup, f)} is empty; nothing was changed.`);
    console.log(`Backup written to ${backup} (outside the repo; keep it private).`);
    await confirm();
    run('npx supabase db query --remote', { ...yes, input: dropOldSql(), stdio: ['pipe', 'inherit', 'inherit'] });
    run(`npx supabase migration repair --remote --status reverted ${OLD_VERSIONS.join(' ')}`, yes);
  }
  // Also finishes seeds a cut-off run left out (the CLI records each seed file it has run).
  run('npx supabase db push --remote --include-seed', yes);

  const { users } = checkResult(
    query(
      'select (select array_agg(version order by version) from supabase_migrations.schema_migrations) as versions, (select count(*) from auth.users) as users, (select count(*) from app.accounts a join auth.users u on u.id = a.id) as accounts',
      yes,
    ),
  );
  console.log(`Schema replaced: ${users} sign-in accounts kept, each with an app account.`);

  const password = randomBytes(24).toString('base64url');
  run('npx supabase db query --remote', { ...yes, input: `alter role swole_api password '${scramVerifier(password)}';`, stdio: ['pipe', 'inherit', 'inherit'] });
  const databaseUrl = apiDatabaseUrl(poolerUrl, ref, password);
  const urlFile = join(backup, 'render-DATABASE_URL.txt');
  writeFileSync(urlFile, `${databaseUrl}\n`, { mode: 0o600 });
  console.log(`The API's DATABASE_URL is in ${urlFile}.`);

  return databaseUrl;
}

async function main() {
  if (!process.argv.includes(CONFIRM_FLAG)) {
    console.error(`This replaces the hosted database's schema. Run it as: npm run deploy:cutover -- ${CONFIRM_FLAG}`);
    process.exit(1);
  }
  await cutover({ confirm: async () => {} });
  copyPhotos();
  console.log('\nCutover done. Next: put that DATABASE_URL in Render → swole-mcp-api → Environment, then `npm run deploy`.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
