// Shared by the deploy scripts. Same scripts run in CI (.github/workflows/deploy.yml) and on a laptop.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** Run a command, streaming output. Never put secrets in `cmd`: pass them via env. */
export function run(cmd, opts = {}) {
  console.log(`\n$ ${cmd}`);
  execSync(cmd, { stdio: 'inherit', ...opts });
}

/** Run a command and return stdout. */
export function out(cmd, opts = {}) {
  return execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], ...opts }).trim();
}

/** Exit with a clear message if any env var is missing. */
export function need(...names) {
  const missing = names.filter((n) => !process.env[n]?.trim());
  if (missing.length) {
    console.error(`Missing ${missing.join(', ')}. Set them in .env.deploy (laptop) or the GitHub "preview" environment (CI). See docs/ci-cd.md.`);
    process.exit(1);
  }
}

export const rootPkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
