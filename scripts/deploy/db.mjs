// Supabase: migrations (+ seed files), edge functions, idempotent reference-data seed.
// Auth: SUPABASE_ACCESS_TOKEN (CI) or `npx supabase login` (laptop). DB password via env only.
import { existsSync, readdirSync } from 'node:fs';
import { need, rootPkg, run } from './lib.mjs';

need('SUPABASE_PROJECT_ID', 'SUPABASE_DB_PASSWORD');

run(`npx supabase link --project-ref ${process.env.SUPABASE_PROJECT_ID}`);
run('npx supabase db push --remote --include-seed --yes');

const fnDir = 'supabase/functions';
const hasFunctions = existsSync(fnDir) && readdirSync(fnDir, { withFileTypes: true }).some((d) => d.isDirectory());
if (hasFunctions) run('npx supabase functions deploy --use-api --yes');
else console.log('No edge functions.');

if (rootPkg.scripts['db:seed']) run('npm run db:seed');
else console.log('No db:seed script yet.');
