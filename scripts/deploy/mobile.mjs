// EAS: if no build has this native fingerprint, start a cloud build; then publish an OTA update.
//   npm run deploy:mobile                  build when native code changed, and always an update
//   npm run deploy:mobile -- --no-update   the build only: for a first install, whose build already has this
//                                          commit's JS (an update needs Metro, too much for a small shell)
// Auth: EXPO_TOKEN (CI) or `npx eas-cli login` (laptop). App env vars come from the EAS "preview" environment.
import { pathToFileURL } from 'node:url';
import { out, run } from './lib.mjs';

const profile = process.env.EAS_PROFILE ?? 'preview';
const cwd = new URL('../../apps/mobile/', import.meta.url);
// eas-cli is not a repo dependency (its optional TS peer breaks the lockfile across OSes); pinned here.
const EAS_CLI = 'npx -y eas-cli@28.3.1';
export const eas = (args) => `${EAS_CLI} ${args} --non-interactive`;
export const easOut = (args) => out(eas(args), { cwd });
/** The variables of an environment (`env:list` never asks anything and refuses --non-interactive). */
export const easEnv = (environment, scope) => out(`${EAS_CLI} env:list ${environment} --scope ${scope}`, { cwd });

/** Build states that end without an app to install: only these don't count as this fingerprint's build. */
const DEAD = ['ERRORED', 'CANCELED', 'PENDING_CANCEL'];
export const usable = (builds) => builds.filter((b) => !DEAD.includes(String(b.status).toUpperCase()));

/** Starts a cloud build unless one with this native code is done or on its way. */
export function buildApp() {
  const fp = JSON.parse(easOut(`fingerprint:generate --platform android --build-profile ${profile} --json`)).hash;
  if (!fp) throw new Error('Could not compute native fingerprint');
  const [build] = usable(JSON.parse(easOut(`build:list --platform android --build-profile ${profile} --fingerprint-hash ${fp} --limit 10 --json`)));
  if (build) console.log(`fingerprint=${fp}: build ${build.id} has this native code (${build.status}), skipping build.`);
  else run(eas(`build --platform android --profile ${profile} --no-wait`), { cwd });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  buildApp();
  if (!process.argv.includes('--no-update')) {
    const sha = process.env.GITHUB_SHA ?? out('git rev-parse --short HEAD');
    run(eas(`update --channel ${profile} --environment ${profile} --platform android --message "OTA ${sha}"`), { cwd });
  }
}
