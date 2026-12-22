// One-time move of the hosted database from the 13 old migrations to the single baseline
// (supabase/migrations/20261220000000_baseline.sql, ADR 0047). Run once from the laptop, then
// deploy as usual (`npm run deploy`). A plain `db push` can't do this: the hosted migration history
// names migrations this branch no longer has.
//
//   npm run deploy:cutover -- --yes-reset-hosted-database
//
// 1. Backs up the hosted database (schema and data) to ~/swole-backups/<time>/, outside the repo.
// 2. Drops the old storage policies and the old auth trigger that a reset keeps (the storage and
//    auth schemas belong to Supabase and survive it) and that the baseline creates again.
// 3. `supabase db reset --remote`: drops the app's schemas and data, applies the baseline and the
//    seeds. Sign-in accounts (auth.users) are kept; the baseline gives each one an app account.
// 4. Checks the result, sets a new password for the API's login (swole_api) and writes the API's
//    DATABASE_URL to the backup folder for Render.
// 5. Copies exercise photos the bucket lacks.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { need, out, run } from './lib.mjs';

export const CONFIRM_FLAG = '--yes-reset-hosted-database';
export const BASELINE_VERSION = '20261220000000';
/** Policies and trigger from the old migrations that live in Supabase's own schemas. */
export const OLD_STORAGE_POLICIES = [
  'avatars: read own folder',
  'avatars: upload to own folder',
  'avatars: update own folder',
  'avatars: delete own folder',
  'avatars: agents read only through the API',
  'avatars: agents upload only through the API',
  'avatars: agents change only through the API',
  'avatars: agents delete only through the API',
];
/** The transaction-mode port of Supabase's pooler, which the API uses (ADR 0048). */
export const POOLER_TRANSACTION_PORT = '6543';

const quoteIdent = (s) => `"${s.replaceAll('"', '""')}"`;

export function preResetSql() {
  return [
    ...OLD_STORAGE_POLICIES.map((p) => `drop policy if exists ${quoteIdent(p)} on storage.objects;`),
    'drop trigger if exists on_auth_user_created on auth.users;',
  ].join('\n');
}

/** The API's DATABASE_URL from the session pooler URL `supabase link` saves. */
export function apiDatabaseUrl(poolerUrl, ref, password) {
  const u = new URL(poolerUrl.trim());
  u.username = `swole_api.${ref}`;
  u.password = encodeURIComponent(password);
  u.port = POOLER_TRANSACTION_PORT;
  u.pathname = '/postgres';
  u.search = '';
  return u.toString();
}

function sqlFile(dir, name, text) {
  const p = join(dir, name);
  writeFileSync(p, text, { mode: 0o600 });
  return p;
}

async function main() {
  if (!process.argv.includes(CONFIRM_FLAG)) {
    console.error(`This resets the hosted database. Run it as: npm run deploy:cutover -- ${CONFIRM_FLAG}`);
    process.exit(1);
  }
  need('SUPABASE_PROJECT_ID', 'SUPABASE_DB_PASSWORD');
  const ref = process.env.SUPABASE_PROJECT_ID;
  const yes = { env: { ...process.env, SUPABASE_YES: '1' } };

  run(`npx supabase link --project-ref ${ref}`);

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = join(homedir(), 'swole-backups', `${ref}-${stamp}`);
  mkdirSync(backup, { recursive: true, mode: 0o700 });
  run(`npx supabase db dump --remote -f "${join(backup, 'schema.sql')}"`);
  run(`npx supabase db dump --remote --data-only --use-copy -f "${join(backup, 'data.sql')}"`);
  console.log(`Backup written to ${backup} (outside the repo; keep it private).`);

  const scratch = join(tmpdir(), `swole-cutover-${stamp}`);
  mkdirSync(scratch, { recursive: true, mode: 0o700 });
  try {
    run(`npx supabase db query --remote --file "${sqlFile(scratch, 'pre-reset.sql', preResetSql())}"`, yes);
    run('npx supabase db reset --remote', yes);

    const check = out(
      `npx supabase db query --remote --read-only --output-format json "select (select array_agg(version order by version) from supabase_migrations.schema_migrations) as versions, (select count(*) from auth.users) as users, (select count(*) from app.accounts a join auth.users u on u.id = a.id) as accounts"`,
    );
    console.log(check);
    if (!check.includes(BASELINE_VERSION)) throw new Error('The migration history does not show the baseline.');

    const password = randomBytes(24).toString('base64url');
    run(`npx supabase db query --remote --file "${sqlFile(scratch, 'api-role.sql', `alter role swole_api password '${password}';`)}"`, yes);
    const poolerFile = 'supabase/.temp/pooler-url';
    if (!existsSync(poolerFile)) throw new Error(`${poolerFile} is missing: run \`npx supabase link --project-ref ${ref}\` again, then re-run only the password step.`);
    const urlFile = join(backup, 'render-DATABASE_URL.txt');
    writeFileSync(urlFile, `${apiDatabaseUrl(readFileSync(poolerFile, 'utf8'), ref, password)}\n`, { mode: 0o600 });
    console.log(`The API's DATABASE_URL is in ${urlFile}. Put it in Render → swole-mcp-api → Environment → DATABASE_URL.`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  run('npm run catalog:images -- --remote');
  console.log('\nCutover done. Next: set DATABASE_URL on Render, then `npm run deploy`.');
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('cutover.mjs')) await main();
