/**
 * A new Android build installed from inside the app on a connected emulator (.github/workflows/device.yml, ADR 0086): Android's
 * question whether Swole may install apps, a No, then a Yes, the notification, and the new build with everything still in it.
 *   node scripts/device/install.mjs <folder for the pictures> <the build after the installed one>
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { APP, find, go, like, logged, open, picture, restarted, seen, sh, tap, use, wait, words } from './phone.mjs';
import { releases } from './releases.mjs';

const FILE = process.argv[3];
const faults = [];
const fault = (what) => {
  console.log(`FAULT: ${what}`);
  faults.push(what);
};
const press = async (what, o) => {
  tap(await find(what, o));
  await wait(1200);
};
const INSTALL = /^Install, \d+ MB$/;
const YES = /^(Update|Install)$/;
const build = () => sh('dumpsys', 'package', APP).match(/versionCode=(\d+)/)?.[1];
const protocol = Number(readFileSync('packages/shared/src/sync.ts', 'utf8').match(/^export const SYNC_PROTOCOL = (\d+);/m)[1]);
const apk = readFileSync(FILE);

const store = await releases();
await use(async () => {
  const had = words();
  store.offer({
    release: {
      platform: 'android', build: 2, version: '1.1.0', protocol, publishedAt: new Date().toISOString(),
      apk: { url: store.url(FILE), size: apk.length, sha256: createHash('sha256').update(apk).digest('hex') },
      whatsNew: [{ id: 90, date: '2027-01-06', items: ['Updates install from inside the app', 'The timer keeps running behind other apps'] }],
    },
  });
  go('/profile/updates');
  await press(/^Check for updates$/);
  await find(/^Build 2 is out$/, { ms: 60_000 });
  await press(INSTALL);
  // The first time, Android asks whether Swole may install apps at all.
  await find(/^Settings$/, { ms: 180_000 });
  picture('android-asks-once');
  await press(/^Settings$/);
  await press(/^Allow from this source$/);
  // Once it may, Android asks about the update at once, over its settings.
  await find(YES, { ms: 60_000 });
  picture('android-asks-to-update');
  await press(/^Cancel$/);
  for (let i = 0; i < 3 && seen().some(like(/^Allow from this source$/)); i++) {
    sh('input', 'keyevent', '4');
    await wait(3000);
  }
  await find(INSTALL, { ms: 60_000 });
  if (seen().some(like(/couldn't install|stopped|damaged/i))) fault('a No to Android read as a failure');
  picture('after-a-no');

  await press(INSTALL);
  await find(YES, { ms: 60_000 });
  restarted();
  tap(seen().find(like(YES)));
  for (const until = Date.now() + 120_000; Date.now() < until && build() !== '2'; ) await wait(2000);
  if (build() !== '2') throw new Error(`the phone still has build ${build()}`);
  // Android tells the new app that it is there in its own time, on this phone after half a minute sometimes.
  const says = () => sh('dumpsys', 'notification', '--noredact').includes('Swole is updated');
  for (const until = Date.now() + 90_000; Date.now() < until && !says(); ) await wait(2000);
  if (!says()) fault('nothing says the app was updated');
  sh('cmd', 'statusbar', 'expand-notifications');
  await wait(2500);
  picture('android-says-it-is-updated');
  sh('cmd', 'statusbar', 'collapse');
  open();
  restarted();
  await find(/^Start workout$/, { ms: 120_000 });
  const workouts = (s) => s.match(/Workouts, (\d+)/)?.[1];
  if (workouts(words()) !== workouts(had)) fault(`${workouts(words())} workouts after installing, ${workouts(had)} before`);
  go('/profile/updates');
  await find(/^This version: 1\.0\.0 \(2\)$/, { ms: 60_000 });
  picture('the-new-build');
}).catch((e) => fault(e.message));
store.stop();
console.log(logged(/ReactNativeJS|AndroidRuntime|PackageInstaller|AppInstaller|ActivityTaskManager: (START|Displayed)/).slice(-80).map((l) => l.slice(0, 420)).join('\n'));
if (faults.length) {
  console.log(`FAULTS:\n${faults.join('\n')}`);
  process.exitCode = 1;
}
