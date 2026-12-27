/**
 * Updates of the app on a connected emulator (.github/workflows/device.yml, ADR 0085): one that is downloaded and restarted into, one
 * during a workout, a server the app is too old for with and without an update to get, no connection, and a new Android build.
 *   node scripts/device/updates.mjs <folder for the pictures> <folder made by next-versions.sh>
 * API_START is the command that starts the API, DB_URL the local database.
 */
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP, drag, find, go, like, logged, network, open, picture, restarted, seen, sh, tap, use, wait, words } from './phone.mjs';
import { releases, updateOf } from './releases.mjs';

const NEXT = process.argv[3];
const faults = [];
const fault = (what) => {
  console.log(`FAULT: ${what}`);
  faults.push(what);
};
const shows = (what) => seen().some(like(what));
const press = async (what, o) => {
  tap(await find(what, o));
  await wait(1200);
};
const protocol = Number(readFileSync('packages/shared/src/sync.ts', 'utf8').match(/^export const SYNC_PROTOCOL = (\d+);/m)[1]);
const release = (build, speaks) => ({
  platform: 'android', build, version: '1.1.0', protocol: speaks, publishedAt: new Date().toISOString(),
  apk: { url: `http://127.0.0.1:4000/swole-${build}.apk`, size: 121_300_000, sha256: 'a'.repeat(64) },
  whatsNew: [{ id: 90, date: '2027-01-06', items: ['Updates install from inside the app', 'The timer keeps running behind other apps'] }],
});
const sql = (q) => execFileSync('psql', [process.env.DB_URL, '-At', '-c', q], { encoding: 'utf8' }).trim();
const saved = (name) => sql(`select count(*) from app.workouts where name = '${name}' and ended_at is not null`);
/** The API of the later version in place of this one's. */
const newerApi = async () => {
  try {
    execFileSync('fuser', ['-k', '3000/tcp'], { stdio: 'ignore' });
  } catch {
    // nothing was running there
  }
  copyFileSync(join(NEXT, 'server.js'), 'apps/api/dist/server.js');
  await wait(1500);
  spawn('bash', [process.env.API_START], { detached: true, stdio: 'ignore' }).unref();
  for (let i = 0; i < 60; i++) {
    if (await fetch('http://127.0.0.1:3000/health').then((r) => r.ok, () => false)) return;
    await wait(500);
  }
  throw new Error('the API did not start');
};
const startWorkout = async () => {
  go('/workout/start');
  await press(/Upper and core$/);
  await press(/^Start workout$/);
  await find(/^End$/);
  await wait(2000);
  await press(/^Set 1 done$/);
};
const finishWorkout = async () => {
  go('/workout/active');
  await press(/^End$/);
  await find(/^Slide to finish$/);
  for (let i = 0, slide; i < 4 && (slide = seen().find(like(/^Slide to finish$/))); i++) {
    drag(slide.x0 + 30, slide.y, slide.x1 - 10, slide.y, 900 + i * 700);
    await wait(4000);
  }
  await find(/^Continue$/);
  go('/');
  await wait(2500);
};
const check = async () => {
  go('/profile/updates');
  await press(/^Check for updates$/);
};
/** Restarts from whatever button is on the screen, and waits for Home. */
const restart = async () => {
  await find(/^Restart$/);
  // The screen under a hold is read too, its bar's button with it: the wide one is the hold's.
  tap(seen().filter((n) => n.kind.includes('Button') && like(/^Restart$/)(n)).sort((a, b) => b.x1 - b.x0 - (a.x1 - a.x0))[0]);
  await wait(4000);
  for (const until = Date.now() + 60_000; shows(/^Update Swole$/); await wait(2000)) if (Date.now() > until) throw new Error('Restart left the app at the update screen');
  await find(/^(Start workout|Resume workout|End)$/i, { ms: 120_000 });
};

const store = await releases();
await use(async () => {
  go('/profile/themes');
  await press(/^Orchid$/);

  // ── nothing new ──
  go('/profile/updates');
  await find(/^Up to date$/, { ms: 60_000 });
  picture('up-to-date');

  // ── an update while a workout runs: it waits ──
  await startWorkout();
  store.offer({ update: updateOf(join(NEXT, 'next')) });
  await check();
  await find(/^After this workout$/, { ms: 120_000 });
  picture('an-update-waits-for-the-workout');
  go('/library');
  await find(/^Resume Upper and core/);
  if (shows(/Update ready/)) fault('the update cut into a running workout');
  await finishWorkout();

  // ── then its bar, a restart, and its news ──
  await find(/^Update ready/);
  picture('update-ready');
  await restart();
  await find(/^Swole is updated/, { ms: 60_000 });
  picture('updated');
  await press(/^View$/);
  await find(/^Rest timers can be paused$/);
  picture('whats-new');
  go('/');
  await wait(1500);
  if (shows(/^Swole is updated/)) fault('the news still shows after it was read');

  // ── the server moves on: nothing to get yet, so the app goes on ──
  await newerApi();
  await startWorkout();
  await finishWorkout();
  await find(/^Sync is paused$/, { ms: 90_000 });
  if (shows(/^Update Swole$/)) fault('held with no update to get');
  picture('too-old-and-nothing-to-get-yet');
  if (saved('Upper and core') !== '1') fault(`the server has ${saved('Upper and core')} workouts, not the one from before it moved on`);

  // ── a build that helps is out: held, but not in a workout, nor with no connection ──
  await startWorkout();
  store.offer({ update: null, release: release(98, protocol + 1) });
  await wait(75_000);
  if (shows(/^Update Swole$/)) fault('held during a workout');
  await finishWorkout().catch(() => {});
  await find(/^Update Swole$/, { ms: 90_000 });
  picture('too-old-with-a-new-build');
  sh('input', 'keyevent', '4');
  await wait(1500);
  go('/');
  await find(/^Update Swole$/, { ms: 30_000 });
  network(false);
  await find(/^Start workout$/, { ms: 60_000 });
  picture('too-old-offline-goes-on');
  network(true);
  await find(/^Update Swole$/, { ms: 60_000 });

  // ── an update that helps: held, and one restart brings everything back ──
  store.offer({ update: updateOf(join(NEXT, 'later')), release: null });
  await find(/^Restart$/, { ms: 180_000 });
  picture('too-old-with-an-update');
  await restart();
  for (const until = Date.now() + 120_000; Date.now() < until && saved('Upper and core') !== '3'; ) await wait(3000);
  if (saved('Upper and core') !== '3') fault(`after the update the server has ${saved('Upper and core')} workouts of 3`);
  if (shows(/Sync is paused|^Update Swole$/)) fault(`still too old after the update: ${words()}`);
  picture('back-in-step');

  // ── a new Android build ──
  store.offer({ update: null, release: release(99, protocol + 1) });
  await check();
  await find(/^Build 99 is out$/, { ms: 60_000 });
  picture('a-new-build');
  go('/');
  await find(/^New version of Swole/);
  picture('a-new-build-bar');

  // ── and it installs from inside the app: a No first, then a Yes ──
  const apk = readFileSync('app-2.apk');
  store.offer({ release: { ...release(2, protocol + 1), apk: { url: store.url('app-2.apk'), size: apk.length, sha256: createHash('sha256').update(apk).digest('hex') } } });
  // The app looks at each start; with a build on offer its page has no button to look with.
  sh('am', 'force-stop', APP);
  open();
  restarted();
  await find(/^Start workout$/, { ms: 120_000 });
  await find(/^New version of Swole/, { ms: 60_000 });
  go('/profile/updates');
  await find(/^Build 2 is out$/, { ms: 60_000 });
  await press(/^Install, \d+ MB$/, { ms: 60_000 });
  // The first time, Android asks whether Swole may install apps at all.
  await find(/^Settings$/, { ms: 180_000 });
  picture('android-asks-once');
  await press(/^Settings$/);
  await press(/^Allow from this source$/);
  sh('input', 'keyevent', '4');
  await find(/^(Update|Install)$/, { ms: 60_000 });
  picture('android-asks-to-update');
  await press(/^Cancel$/);
  await find(/^Install, \d+ MB$/, { ms: 60_000 });
  if (shows(/couldn't install|stopped|damaged/i)) fault('a No to Android read as a failure');
  await press(/^Install, \d+ MB$/);
  await find(/^(Update|Install)$/, { ms: 60_000 });
  restarted();
  tap(seen().find(like(/^(Update|Install)$/)));
  const build = () => sh('dumpsys', 'package', APP).match(/versionCode=(\d+)/)?.[1];
  for (const until = Date.now() + 120_000; Date.now() < until && build() !== '2'; ) await wait(2000);
  if (build() !== '2') throw new Error(`the phone still has build ${build()}`);
  await wait(4000);
  const told = sh('dumpsys', 'notification', '--noredact').includes('Swole is updated');
  if (!told) fault('nothing says the app was updated');
  sh('cmd', 'statusbar', 'expand-notifications');
  await wait(2500);
  picture('android-says-it-is-updated');
  sh('cmd', 'statusbar', 'collapse');
  open();
  restarted();
  await find(/^Start workout$/, { ms: 120_000 });
  go('/profile/updates');
  await find(/^This version: 1\.0\.0 \(2\)$/, { ms: 60_000 });
  picture('the-new-build');
}).catch((e) => fault(e.message));
store.stop();
// What the updater said, and any error of the app's own.
console.log(logged(/dev\.expo\.updates|ReactNativeJS|AndroidRuntime|unstable|ReactHost/).filter((l) => !/DownloadProgress/.test(l)).slice(-140).map((l) => l.slice(0, 420)).join('\n'));
if (faults.length) {
  console.log(`FAULTS:\n${faults.join('\n')}`);
  process.exitCode = 1;
}
