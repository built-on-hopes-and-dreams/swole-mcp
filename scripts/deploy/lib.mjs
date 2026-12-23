// Shared by the deploy scripts. They hold all of the pipeline's logic, so it runs the same in GitHub
// Actions, in any other CI, or on a laptop (.env.deploy).
import { execFileSync, execSync } from 'node:child_process';

/** Run a command, streaming output. Never put secrets in `cmd`: pass them via env or `input`. */
export function run(cmd, opts = {}) {
  console.log(`\n$ ${cmd}`);
  execSync(cmd, { stdio: 'inherit', ...opts });
}

/** Run a command and return stdout. */
export function out(cmd, opts = {}) {
  return execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 256 * 1024 * 1024, ...opts }).trim();
}

/** The keys the pipeline needs (docs/ci-cd.md). Everything else is in the repo or asked of the services. */
export const SECRETS = {
  SUPABASE_ACCESS_TOKEN: 'Supabase → Account → Access Tokens',
  SUPABASE_DB_PASSWORD: 'Supabase → project → Database → Settings',
  SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID: 'Google Cloud → Credentials → the web OAuth client',
  SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET: 'Google Cloud → Credentials → the web OAuth client',
  RENDER_API_KEY: 'Render → Account Settings → API Keys',
  EXPO_TOKEN: 'Expo → Access tokens',
};

/** Throws naming every missing key at once, so one look is enough to add them all. */
export function need(...names) {
  const missing = names.filter((n) => !process.env[n]?.trim());
  if (missing.length) throw new Error(`Missing ${missing.map((n) => `${n} (${SECRETS[n]})`).join('; ')}. Add them to the GitHub "preview" environment, or to .env.deploy on a laptop. See docs/ci-cd.md.`);
  // A key broken over two lines would end up quoted in an HTTP error. The database password may hold spaces.
  const broken = names.filter((n) => (n === 'SUPABASE_DB_PASSWORD' ? /[\r\n]/ : /\s/).test(process.env[n]));
  if (broken.length) throw new Error(`${broken.join(', ')} has a space or line break in it: paste it again, alone.`);
}

/** For the scripts CI runs: a failure prints its message alone. Node would add a failed command's output, which can hold more than a public log should. */
export function printOnlyMessages() {
  process.on('uncaughtException', (e) => {
    console.error(`\n${e.message}`);
    process.exit(1);
  });
}

/** Never let a secret made here show in a CI log (GitHub hides only the ones it stores itself). */
export function mask(value) {
  if (process.env.GITHUB_ACTIONS) console.log(`::add-mask::${value}`);
}

export const head = () => out('git rev-parse HEAD');

/** Files outside a workspace that change what Render builds; Turborepo doesn't count them. */
const API_ROOT_FILES = ['.dockerignore', 'tsconfig.base.json', 'package.json'];

/**
 * Whether the API must be built again: something it is made of changed since `base`, the commit that is
 * live now. Asking what is live, not what the last push was, means a failed deploy is caught up by the next one.
 */
export function apiChangedSince(base) {
  if (!/^[0-9a-f]{40}$/.test(base ?? '')) return true;
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    git('cat-file', '-e', `${base}^{commit}`);
  } catch {
    return true; // a commit this clone doesn't have (rewritten history): nothing to compare with
  }
  if (git('diff', '--name-only', base, 'HEAD', '--', ...API_ROOT_FILES).trim()) return true;
  const { data } = JSON.parse(out(`npx turbo query affected --packages --base ${base} --head HEAD`));
  return data.affectedPackages.items.some((i) => i.name === '@swole/api');
}
