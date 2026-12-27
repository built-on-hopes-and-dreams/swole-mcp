// Follows the newest app build on Expo to its end, after a deploy (app-build.yml): the deploy starts one and
// doesn't wait, since a build can sit in Expo's queue for longer than a deploy should hold up the next.
// Prints its state, its version, its commit and its page; fails when the build did. A finished one is released (release.mjs),
// which is what the installed apps hear of.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { need, out, printOnlyMessages } from './lib.mjs';
import { EAS_CLI, MOBILE, usable } from './mobile.mjs';
import { release } from './release.mjs';

const EVERY_MS = 60_000;
const LONGEST_MS = 150 * 60_000;

/** What a build's row says, on one line, and whether it is over. */
export function progress(b, page) {
  const state = String(b.status).toUpperCase().replaceAll('_', ' ');
  const said = `build ${b.appBuildVersion ?? '?'} of ${String(b.gitCommitHash ?? '?').slice(0, 7)}: ${state}. ${page}/builds/${b.id}`;
  const failed = usable([b]).length === 0;
  return { said: failed && b.error?.message ? `${said}\n${b.error.message}` : said, over: failed || state === 'FINISHED', failed };
}

async function main() {
  need('EXPO_TOKEN');
  const { expo } = JSON.parse(readFileSync(new URL('app.json', MOBILE), 'utf8'));
  const page = `https://expo.dev/accounts/${expo.owner}/projects/${expo.slug}`;
  const until = Date.now() + LONGEST_MS;
  for (let before = ''; ; ) {
    const [newest] = JSON.parse(out(`${EAS_CLI} build:list --platform android --build-profile preview --limit 1 --json --non-interactive`, { cwd: MOBILE }));
    if (!newest) throw new Error('Expo has no app build yet.');
    const { said, over, failed } = progress(newest, page);
    if (said !== before) console.log(`${new Date().toISOString()} ${said}`);
    before = said;
    if (failed) throw new Error('The app build did not finish. The page above has its log; the next deploy starts a new one.');
    if (over) return console.log(await release(newest));
    if (Date.now() > until) throw new Error('Still building. Run this again to go on following it.');
    await new Promise((r) => setTimeout(r, EVERY_MS));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  printOnlyMessages();
  await main();
}
