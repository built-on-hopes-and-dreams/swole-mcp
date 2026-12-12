// EAS: if no finished build has this native fingerprint, start a cloud build; always publish an OTA update.
// Auth: EXPO_TOKEN (CI) or `npx eas-cli login` (laptop). App env vars come from the EAS "preview" environment.
import { out, run } from './lib.mjs';

const profile = process.env.EAS_PROFILE ?? 'preview';
const cwd = new URL('../../apps/mobile/', import.meta.url);
// eas-cli is not a repo dependency (its optional TS peer breaks the lockfile across OSes); pinned here.
const eas = (args) => `npx -y eas-cli@28.3.1 ${args} --non-interactive`;

const fp = JSON.parse(out(eas(`fingerprint:generate --platform android --build-profile ${profile} --json`), { cwd })).hash;
if (!fp) throw new Error('Could not compute native fingerprint');
const builds = JSON.parse(
  out(eas(`build:list --platform android --build-profile ${profile} --status finished --fingerprint-hash ${fp} --limit 1 --json`), { cwd }),
);
console.log(`fingerprint=${fp} matching_builds=${builds.length}`);

if (builds.length === 0) run(eas(`build --platform android --profile ${profile} --no-wait`), { cwd });
else console.log('Native code unchanged: skipping build.');

const sha = process.env.GITHUB_SHA ?? out('git rev-parse --short HEAD');
run(eas(`update --channel ${profile} --environment ${profile} --platform android --message "OTA ${sha}"`), { cwd });
