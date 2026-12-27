// The app step, on Expo: a cloud build (APK) when native code changed since the last one, else an
// over-the-air update. The app's settings are written to Expo's "preview" environment first, from the
// same places the API's come from.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { head, need, out, printOnlyMessages, run } from './lib.mjs';
import { LATEST } from './release.mjs';
import { findService, renderApi } from './render.mjs';
import { readSettings } from './settings.mjs';

const PROFILE = 'preview';
export const MOBILE = new URL('../../apps/mobile/', import.meta.url);
const cwd = MOBILE;
// eas-cli is not a repo dependency (its optional TS peer breaks the lockfile across OSes); pinned here.
export const EAS_CLI = 'npx -y eas-cli@28.3.1';
const eas = (args) => `${EAS_CLI} ${args} --non-interactive`;

/** Build states that end without an app to install: only these don't count as this native code's build. */
const DEAD = ['ERRORED', 'CANCELED', 'PENDING_CANCEL'];
export const usable = (builds) => builds.filter((b) => !DEAD.includes(String(b.status).toUpperCase()));

/** Expo's "preview" variables: what the app is built with (docs/ci-cd.md). All public. */
export const appEnv = (settings, apiUrl) => ({
  EXPO_PUBLIC_API_BASE_URL: apiUrl,
  EXPO_PUBLIC_SUPABASE_URL: settings.plain.SUPABASE_URL,
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: settings.plain.SUPABASE_PUBLISHABLE_KEY,
  EXPO_PUBLIC_RELEASE_URL: LATEST,
});

/** Writes them only when Expo has something else, so a normal deploy needs no write there. */
function pushEnv(vars) {
  const has = out(`${EAS_CLI} env:list ${PROFILE}`, { cwd }).split('\n').map((l) => l.trim());
  if (Object.entries(vars).every(([k, v]) => has.includes(`${k}=${v}`))) return console.log("Expo's variables are up to date.");
  const dir = mkdtempSync(join(tmpdir(), 'swole-eas-'));
  try {
    const file = join(dir, 'preview.env');
    writeFileSync(file, Object.entries(vars).map(([k, v]) => `${k}=${v}\n`).join(''));
    // env:push never asks with --force, and refuses --non-interactive.
    run(`${EAS_CLI} env:push ${PROFILE} --path "${file}" --force`, { cwd });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  need('EXPO_TOKEN', 'RENDER_API_KEY');
  const settings = readSettings();
  const service = await findService(renderApi(process.env.RENDER_API_KEY), settings.service);
  pushEnv(appEnv(settings, service.url));

  const fp = JSON.parse(out(eas(`fingerprint:generate --platform android --build-profile ${PROFILE} --json`), { cwd })).hash;
  if (!fp) throw new Error('Could not compute the native fingerprint.');
  const [build] = usable(JSON.parse(out(eas(`build:list --platform android --build-profile ${PROFILE} --fingerprint-hash ${fp} --limit 10 --json`), { cwd })));
  // A new build has this commit's JS in it already.
  if (!build) return run(eas(`build --platform android --profile ${PROFILE} --no-wait`), { cwd });
  console.log(`The native code hasn't changed since build ${build.id} (${build.status}): sending an update.`);
  run(eas(`update --channel ${PROFILE} --environment ${PROFILE} --platform android --message "OTA ${head().slice(0, 7)}"`), { cwd });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  printOnlyMessages();
  await main();
}
