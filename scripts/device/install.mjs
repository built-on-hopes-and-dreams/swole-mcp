/**
 * A new Android build installed from inside the app on a connected emulator (.github/workflows/device.yml, ADR 0086): Android's
 * question whether Swole may install apps, a No, then a Yes, the notification, and the new build with everything still in it. The phone
 * starts on the app that is live now, with a theme of its own and a weigh-in the server hasn't got; the first try finds too little room.
 *   node scripts/device/install.mjs <folder for the pictures> <the build after the installed one>
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { LIFTER } from './lifter.mjs';
import { APP, find, go, like, logged, open, picture, reached, restarted, seen, sh, since, tap, type, use, wait, words } from './phone.mjs';
import { oldServer } from './old-server.mjs';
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
const protocolIn = (source) => Number(source.match(/^export const SYNC_PROTOCOL = (\d+);/m)[1]);
const protocol = protocolIn(readFileSync('packages/shared/src/sync.ts', 'utf8'));
const live = protocolIn(execFileSync('git', ['show', `${process.env.LIVE ?? 'origin/main'}:packages/shared/src/sync.ts`], { encoding: 'utf8' }));
const apk = readFileSync(FILE);
const server = (on) => [3000, 54321].forEach((port) => reached(port, on));
const sent = () => Number(execFileSync('psql', [process.env.DB_URL, '-At', '-c', `select count(*) from app.body_measurements m join auth.users u on u.id = m.owner_id where u.email = '${LIFTER.email}'`], { encoding: 'utf8' }));
/** Free space on the phone, and a file that takes all of it but `leave` MB. */
const FILL = '/data/local/tmp/fill';
const free = () => Number(sh('df', '-k', '/data').trim().split('\n').at(-1).trim().split(/\s+/)[3]) / 1024;
const fill = (leave) => sh('fallocate', '-l', `${Math.floor(free() - leave)}M`, FILL);
const THEME = 'Ronin';

/** How long the app takes from nothing to its first frame, ms, and the room it takes on the phone, MB: for the log, to set one build against the other. */
const weigh = async (name) => {
  const took = [];
  for (let i = 0; i < 5; i++) {
    sh('am', 'force-stop', APP);
    restarted();
    await wait(1500);
    took.push(Number(sh('am', 'start', '-W', '-n', `${APP}/.MainActivity`).match(/TotalTime: (\d+)/)?.[1]));
    await wait(1500);
  }
  const home = sh('pm', 'path', APP).trim().split('\n')[0].replace('package:', '').replace(/\/[^/]+$/, '');
  // The file and what is unpacked from it; what Android compiles from it later is Android's own, and closed to us.
  const room = sh('du', '-cm', ...sh('ls', home).split(/\s+/).filter((file) => file && file !== 'oat').map((file) => `${home}/${file}`)).trim().split('\n').at(-1).split(/\s/)[0];
  console.log(`${name}: first frame after ${took.sort((a, b) => a - b).join(', ')} ms; its files take ${room} MB`);
};

const store = await releases();
// The live app is up to date until the new server takes over.
const asItWas = live === protocol ? null : await oldServer(live, protocol);
if (asItWas) reached(3000, true, asItWas.port);
await use(async () => {
  await weigh('the live build');
  await find(/^Start workout$/i, { ms: 120_000 });
  const had = words();
  store.offer({
    release: {
      platform: 'android', build: 2, version: '1.1.0', protocol, publishedAt: new Date().toISOString(),
      apk: { url: store.url(FILE), size: apk.length, sha256: createHash('sha256').update(apk).digest('hex') },
      whatsNew: [{ id: 90, date: '2027-01-06', items: ['Updates install from inside the app', 'The timer keeps running behind other apps'] }],
    },
  });
  go('/profile/themes');
  await press(new RegExp(`^${THEME}$`));
  await wait(3000);
  // From here on only the new app can be fetched: what is done now waits on the phone for the server.
  const before = sent();
  server(false);
  asItWas?.stop();
  go('/body/weigh');
  await find(/^Weight$/, { kind: 'EditText' });
  await type(seen().filter((n) => n.kind.includes('EditText')).findIndex(like(/^Weight$/)), '80.2');
  if (seen().some(like(/^Next$/))) {
    tap(seen().filter(like(/^Done$/)).filter((n) => n.y1 > n.y0).at(-1));
    await wait(1500);
  }
  tap(seen().filter(like(/^Save$/)).filter((n) => n.y1 > n.y0).at(-1));
  await wait(4000);
  go('/body');
  await find(/80\.2/, { ms: 60_000 });
  picture('made-with-the-server-away');
  if (sent() !== before) fault('the weigh-in reached the server, so nothing was left to lose');

  go('/profile/updates');
  await press(/^Check for updates$/);
  await find(/^Build 2 is out$/, { ms: 60_000 });
  fill(apk.length / 1e6 / 2);
  await press(INSTALL);
  // The live app, up to build 13, calls it a stopped download; from 14 on it says there is no room, before it starts.
  await find(/not enough free space|The download stopped/i, { ms: 180_000 });
  picture('too-little-room');
  sh('rm', '-f', FILL);
  await press(/^Try again$/);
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
  const began = since();
  open();
  restarted();
  await find(/^Start workout$/i, { ms: 120_000 });
  console.log(`the new build opened ${since() - began} s after it was started`);
  picture('opened-after-installing');
  const workouts = (s) => s.match(/Workouts, (\d+)/)?.[1];
  if (workouts(words()) !== workouts(had)) fault(`${workouts(words())} workouts after installing, ${workouts(had)} before`);
  go('/profile/updates');
  await find(/^This version: 1\.0\.0 \(2\)$/, { ms: 60_000 });
  picture('the-new-build');
  // An invite's web link belongs to this app once Android has checked our address, which it can't from here: said by hand, as Android's settings can.
  const [{ host }] = JSON.parse(readFileSync('apps/mobile/app.json', 'utf8')).expo.android.intentFilters[0].data;
  sh('pm', 'set-app-links', '--package', APP, '2', host);
  // Which app a tap on a link opens. Android treats it as a tap on a link only with both categories, as every app sends it.
  const taker = (url) => sh('cmd', 'package', 'resolve-activity', '--brief', '-a', 'android.intent.action.VIEW', '-c', 'android.intent.category.DEFAULT', '-c', 'android.intent.category.BROWSABLE', '-d', url).trim().split('\n').at(-1);
  const [invite, other] = ['/u/checklifter', '/get'].map((path) => taker(`https://${host}${path}`));
  if (!invite.startsWith(`${APP}/`)) fault(`an invite link opens ${invite}, not the app; ${sh('pm', 'get-app-links', APP).trim().replace(/\s+/g, ' ')}`);
  if (other.startsWith(`${APP}/`)) fault('the app claims pages that are not invites');
  go('/profile/themes');
  const card = await find(new RegExp(`^${THEME}$`), { ms: 30_000 });
  if (!card.checked) fault(`${THEME} is no longer the theme`);
  picture('its-theme');
  go('/body');
  await find(/80\.2/, { ms: 60_000 });
  picture('its-unsent-weigh-in');
  await weigh('the new build');
  server(true);
  for (const until = Date.now() + 120_000; Date.now() < until && sent() === before; ) await wait(3000);
  if (sent() !== before + 1) fault(`the server has ${sent()} measurements, ${before} before the one made offline`);
}).catch((e) => fault(e.message));
server(true);
sh('rm', '-f', FILL);
store.stop();
asItWas?.stop();
console.log(logged(/ReactNativeJS|AndroidRuntime|PackageInstaller|AppInstaller|ActivityTaskManager: (START|Displayed)/).slice(-80).map((l) => l.slice(0, 420)).join('\n'));
if (faults.length) {
  console.log(`FAULTS:\n${faults.join('\n')}`);
  process.exitCode = 1;
}
