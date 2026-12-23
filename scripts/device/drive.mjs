/**
 * Uses the installed app on a connected emulator the way a person would, and keeps a picture of every
 * step (.github/workflows/device.yml): signs in as the made-up lifter, reads Home, turns and taps the 3D
 * body, opens and leaves it many times, and fails if the app ends, freezes or never shows a body.
 *   node scripts/device/drive.mjs <folder for the pictures>
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LIFTER } from './lifter.mjs';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });
const APP = 'com.swolemcp.app';
const adb = (args, o = {}) => execFileSync('adb', args, { maxBuffer: 1 << 28, timeout: 60_000, killSignal: 'SIGKILL', ...o });
const sh = (...args) => adb(['shell', ...args], { encoding: 'utf8' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const began = Date.now();
const since = () => Math.round((Date.now() - began) / 1000);
let step = 0;
function picture(name) {
  const file = `${String(++step).padStart(2, '0')}-${name}.png`;
  writeFileSync(join(OUT, file), adb(['exec-out', 'screencap', '-p']));
  // A small copy in the log too, so a run can be looked at with nothing but its log (a made-up account; nobody's data).
  const small = execFileSync('cwebp', ['-quiet', '-q', '60', '-resize', '480', '0', join(OUT, file), '-o', '-'], { maxBuffer: 1 << 26 });
  console.log(`picture ${file} data:image/webp;base64,${small.toString('base64')}`);
}

/** Everything on the screen that says something: its words and where it is. */
function seen() {
  for (let i = 0; i < 4; i++) {
    try {
      sh('uiautomator', 'dump', '/sdcard/ui.xml');
      const xml = sh('cat', '/sdcard/ui.xml');
      const nodes = [...xml.matchAll(/<node [^>]*?>/g)].map(([n]) => {
        const of = (k) => (n.match(new RegExp(` ${k}="([^"]*)"`)) ?? [])[1] ?? '';
        const [x0, y0, x1, y1] = (of('bounds').match(/\d+/g) ?? [0, 0, 0, 0]).map(Number);
        return { text: of('text'), says: of('content-desc'), kind: of('class'), focused: of('focused') === 'true', x0, y0, x1, y1, x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
      });
      // The emulator's own launcher is slow to wake, and its "isn't responding" window covers the app.
      const stuck = nodes.find((n) => /isn.t responding/.test(n.text));
      if (!stuck) return nodes;
      if (/swole/i.test(stuck.text)) throw new Error(`the app froze: ${stuck.text}`);
      console.log(`${since()} s: ${stuck.text}`);
      const goOn = nodes.find((n) => n.text === 'Close app');
      if (goOn) tap(goOn);
    } catch (e) {
      if (/the app froze/.test(e.message)) throw e;
      // The screen was moving; look again.
      console.log(`${since()} s: the screen could not be read (${String(e.stderr ?? e.message).trim().slice(0, 160)})`);
    }
  }
  return [];
}
const words = () => seen().filter((n) => n.text || n.says || n.kind.includes('EditText')).map((n) => `[${n.kind.split('.').pop()}] ${n.text || n.says}`).join(' | ').slice(0, 3000);
const pid = () => {
  try {
    return sh('pidof', APP).trim();
  } catch {
    return '';
  }
};
let started = '';
function alive(when) {
  const now = pid();
  if (!now || (started && now !== started)) {
    picture('the-app-ended');
    throw new Error(`the app ended: ${when}`);
  }
}
const like = (what) => (n) => what.test(n.text) || what.test(n.says);
async function find(what, { ms = 30_000, kind } = {}) {
  const until = Date.now() + ms;
  for (;;) {
    if (started) alive(`waiting for ${what}`);
    const n = seen().find((e) => like(what)(e) && (!kind || e.kind.includes(kind)) && e.y1 > e.y0);
    if (n) return n;
    if (Date.now() > until) {
      picture('not-found');
      throw new Error(`${what} never showed. On the screen: ${words()}`);
    }
    await wait(700);
  }
}
const tap = (n) => sh('input', 'tap', String(Math.round(n.x)), String(Math.round(n.y)));
/** Types into the nth box, once it is the one with the caret. */
async function type(nth, text) {
  const box = () => seen().filter((n) => n.kind.includes('EditText'))[nth];
  for (let i = 0; i < 8; i++) {
    const b = box();
    if (b?.focused) {
      sh('input', 'text', text);
      await wait(600);
      return;
    }
    if (b) tap(b);
    await wait(900);
  }
  picture('not-found');
  throw new Error(`text box ${nth + 1} never took the caret. On the screen: ${words()}`);
}
const drag = (x0, y0, x1, y1, ms = 300) => sh('input', 'swipe', ...[x0, y0, x1, y1, ms].map((v) => String(Math.round(v))));
const [W, H] = sh('wm', 'size').match(/(\d+)x(\d+)/).slice(1).map(Number);
async function scrollTo(what, by = 0.45) {
  for (let i = 0; i < 14; i++) {
    alive(`scrolling to ${what}`);
    const n = seen().find(like(what));
    if (n && n.y1 < H * 0.86 && n.y0 > H * 0.08) return n;
    drag(W * 0.1, H * 0.7, W * 0.1, H * (0.7 - by), 500);
    await wait(500);
  }
  picture('not-found');
  throw new Error(`${what} isn't on the page. On the screen: ${words()}`);
}
/** What the app holds, MB, as the kernel counts it. */
const memory = () => Number(sh('cat', `/proc/${pid()}/status`).match(/VmRSS:\s+(\d+)/)?.[1] ?? 0) / 1024;
const BODY = /^3D body[.,]/;
const FAILED = /3D body (couldn't start|is off)/;

function open() {
  sh('am', 'start', '-W', '-n', `${APP}/.MainActivity`);
}

try {
  sh('settings', 'put', 'global', 'window_animation_scale', '1');
  // Typed as on a real keyboard, so the one on the screen never covers what is tapped next.
  sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '0');
  // From here on the phone shows no such windows; if the app itself freezes, its log says so.
  sh('settings', 'put', 'global', 'hide_error_dialogs', '1');
  adb(['logcat', '-c']);
  open();
  await find(/^/, { ms: 120_000, kind: 'EditText' });
  started = pid();
  picture('sign-in');
  await type(0, LIFTER.email);
  await type(1, LIFTER.password);
  tap(await find(/^sign in$/i, { kind: 'Button' }));
  // The first sync, then Home.
  await find(/^(Start workout|Not now|Skip|Allow|Don.t allow)$/i, { ms: 240_000 });
  for (let i = 0; i < 4; i++) {
    const asks = seen().find(like(/^(Not now|Skip|Don.t allow|Maybe later)$/i));
    if (!asks) break;
    picture('asks');
    tap(asks);
    await wait(1500);
  }
  await find(/^Last 14 days$/, { ms: 60_000 });
  picture('home-7-days');
  // TEMPORARY: only the exercise swipe.
  {
    const go = async (name, y, ms, dy = 0, x0 = 0.85, x1 = 0.2) => {
      sh('am', 'start', '-a', 'android.intent.action.VIEW', '-d', 'swole:///exercise/cat-bench', APP);
      await wait(3500);
      const start = Date.now();
      drag(W * x0, H * y, W * x1, H * (y + dy), ms);
      console.log(`${name}: swipe took ${Date.now() - start} ms`);
      await wait(1500);
      picture(name);
      sh('input', 'keyevent', '4');
      await wait(1500);
    };
    await go('fast-as-before', 0.78, 250, 0.01);
    await go('fast-level', 0.78, 250);
    await go('slow-level', 0.78, 900);
    await go('on-words', 0.65, 600);
    await go('from-the-middle', 0.78, 600, 0, 0.6, 0.15);
    sh('am', 'start', '-a', 'android.intent.action.VIEW', '-d', 'swole:///exercise/cat-bench', APP);
    await wait(3500);
    tap(await find(/^Your stats$/));
    await wait(1500);
    picture('tab-tapped');
    drag(W * 0.85, H * 0.78, W * 0.2, H * 0.78, 600);
    await wait(1500);
    picture('then-swiped');
    sh('input', 'motionevent', 'DOWN', String(W * 0.8), String(H * 0.7));
    for (const x of [0.75, 0.7, 0.6, 0.5, 0.45]) sh('input', 'motionevent', 'MOVE', String(W * x), String(H * 0.7));
    picture('held-half-way');
    sh('input', 'motionevent', 'UP', String(W * 0.45), String(H * 0.7));
    throw new Error('done with the swipe trial');
  }
  tap(await find(/^Last 14 days$/));
  await wait(700);
  picture('home-14-days');
  tap(await find(/^Last 30 days$/));
  await wait(700);
  picture('home-30-days');
  tap(await find(/^Last 7 days$/));

  const body = await scrollTo(BODY, 0.35);
  await wait(3000);
  picture('body');
  if (seen().some(like(FAILED))) throw new Error('the 3D body did not start');
  const at = (fx, fy) => ({ x: body.x0 + (body.x1 - body.x0) * fx, y: body.y0 + (body.y1 - body.y0) * fy });
  drag(at(0.3, 0.5).x, at(0.3, 0.5).y, at(0.8, 0.5).x, at(0.8, 0.5).y, 400);
  await wait(1500);
  picture('body-turned');
  // A drag upwards that starts on the body moves the page.
  const before = (await find(BODY)).y0;
  drag(at(0.5, 0.6).x, at(0.5, 0.6).y, at(0.5, 0.3).x, at(0.5, 0.3).y, 400);
  await wait(900);
  const after = seen().find(like(BODY))?.y0 ?? -1;
  if (after >= before - 20) throw new Error(`a drag up on the body did not scroll the page (${before} to ${after})`);
  drag(at(0.5, 0.3).x, at(0.5, 0.3).y, at(0.5, 0.6).x, at(0.5, 0.6).y, 400);
  await wait(900);
  tap(await find(/^Turn the body around$/));
  await wait(1500);
  picture('body-other-side');
  const b2 = await find(BODY);
  const p = (fx, fy) => ({ x: b2.x0 + (b2.x1 - b2.x0) * fx, y: b2.y0 + (b2.y1 - b2.y0) * fy });
  for (const [i, name] of ['tap-group', 'tap-muscle', 'tap-behind', 'tap-further-behind'].entries()) {
    tap(i ? p(0.5, 0.5) : p(0.46, 0.25));
    await wait(1600);
    picture(name);
  }
  if (!seen().some(like(/ chosen\.$/))) throw new Error('taps on the body chose nothing');
  tap(p(0.02, 0.02));
  await wait(1200);
  await scrollTo(/^Share of the work by region/, 0.3);
  await wait(500);
  picture('radar');

  // In and out, again and again: other tabs, away from the app and back.
  const start = memory();
  console.log(`before the rounds: ${since()} s, ${start.toFixed(0)} MB`);
  for (let i = 0; i < 15; i++) {
    tap(await find(/^(Library|Library tab)/));
    await wait(700);
    if (!i) console.log(`left the body: ${since()} s`);
    tap(await find(/^(Dashboard|Dashboard tab)/));
    await wait(900);
    alive(`changing tabs, round ${i + 1}`);
    console.log(`tabs ${i + 1}: ${since()} s, ${memory().toFixed(0)} MB`);
  }
  // The same without a body, to tell what the tabs hold from what the body holds.
  const tabs = memory();
  for (let i = 0; i < 10; i++) {
    tap(await find(/^(Library|Library tab)/));
    await wait(700);
    tap(await find(/^(Progress|Progress tab)/));
    await wait(900);
  }
  console.log(`memory: ${tabs.toFixed(0)} MB, then ${memory().toFixed(0)} MB after 10 rounds of tabs with no body`);
  tap(await find(/^(Dashboard|Dashboard tab)/));
  await wait(900);
  for (let i = 0; i < 8; i++) {
    sh('input', 'keyevent', '3');
    await wait(900);
    open();
    await wait(1200);
    alive(`leaving the app and coming back, round ${i + 1}`);
    console.log(`away ${i + 1}: ${since()} s, ${memory().toFixed(0)} MB`);
  }
  await scrollTo(/^Share of the work by region/, 0.3);
  drag(W * 0.1, H * 0.4, W * 0.1, H * 0.75, 500);
  await wait(3500);
  picture('body-after-coming-back');
  if (seen().some(like(FAILED))) throw new Error('the 3D body did not come back');
  const end = memory();
  console.log(`memory: ${start.toFixed(0)} MB before 23 rounds, ${end.toFixed(0)} MB after`);
  if (start && end > start + 150) throw new Error('memory kept growing');

  // The box with two pages, on a finished workout.
  sh('am', 'start', '-a', 'android.intent.action.VIEW', '-d', 'swole:///exercise/cat-bench', APP);
  const dots = await find(/Show Body$/, { ms: 30_000 });
  picture('exercise-muscles');
  tap(dots);
  await wait(3500);
  picture('exercise-body');
  if (seen().some(like(FAILED))) throw new Error("the exercise's 3D body did not start");
  sh('input', 'keyevent', '4');
  await wait(1500);
  alive('after closing the exercise');

  // The rest of the app, once over. Every screen is looked at before a fault ends the run.
  const faults = [];
  const show = async (name, path, ms = 2500) => {
    sh('am', 'start', '-a', 'android.intent.action.VIEW', '-d', `swole://${path}`, APP);
    await wait(ms);
    alive(`opening ${path}`);
    picture(name);
    const said = words();
    if (!said) faults.push(`${path} is blank`);
    if (/something went wrong|couldn.t open/i.test(said)) faults.push(`${path} shows an error: ${said.slice(0, 300)}`);
  };
  const chosenPage = () => words().slice(0, 1500);
  await show('exercise', '/exercise/cat-bench');
  const about = chosenPage();
  // Below the muscles box, which has two pages of its own.
  drag(W * 0.85, H * 0.78, W * 0.2, H * 0.79, 250);
  await wait(1500);
  picture('exercise-swiped');
  if (chosenPage() === about) faults.push('a sideways swipe on an exercise did not change its page');
  await show('home', '/');
  drag(W * 0.85, H * 0.72, W * 0.2, H * 0.73, 250);
  await wait(1500);
  picture('home-after-a-sideways-swipe');
  if (!seen().some(like(/^Last 14 days$/))) faults.push('a sideways swipe on Home left it');
  await show('library', '/library');
  const cards = words();
  drag(W * 0.35, H * 0.6, W * 0.35, H * 0.25, 400);
  await wait(1200);
  picture('library-scrolled-from-a-card');
  if (words() === cards) faults.push('Library did not scroll from a card');
  await show('progress', '/progress');
  await show('lifestyle', '/lifestyle');
  await show('network', '/network');
  await show('sleep-log', '/sleep/log');
  await show('attributions', '/profile/attributions');
  await show('start-a-workout', '/workout/start');
  console.log(`start: ${words()}`);
  sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1');
  await show('weigh-in', '/body/weigh');
  const box = seen().find((n) => n.kind.includes('EditText'));
  if (box) {
    tap(box);
    await wait(2500);
    picture('weigh-in-with-the-keyboard');
  }
  console.log(`weigh-in: ${words()}`);
  alive('at the end');
  if (faults.length) throw new Error(faults.join('\n'));
} finally {
  const log = adb(['logcat', '-d', '-t', '40000'], { encoding: 'utf8' });
  writeFileSync(join(OUT, 'logcat.txt'), log);
  const bad = log.split('\n').filter((l) => /FATAL EXCEPTION|Fatal signal|ANR in com\.swolemcp|EXGL|ReactNativeJS.*(Error|error)|AndroidRuntime.*(Exception|Error)|handleHostException|FabricUIManager: java/.test(l));
  if (bad.length) console.log(bad.slice(0, 60).join('\n'));
  // What the app itself said, and what the phone said about it, last thing first to matter.
  const own = new Set([...log.matchAll(/ActivityManager: Start proc (\d+):com\.swolemcp/g)].map((m) => m[1]));
  const about = log.split('\n').filter((l) => (/ActivityManager|ActivityTaskManager|DEBUG|lmkd/.test(l) && /swolemcp/.test(l)) || (own.has(l.trim().split(/\s+/)[2]) && /^\S+ \S+\s+\d+\s+\d+ [WEFI] /.test(l)))
    .filter((l) => !/: \tat |already finished thread|nativeloader|CoreBackPreview|before receiving UP/.test(l));
  console.log(`the app's log:\n${about.slice(-220).map((l) => l.slice(0, 1200)).join('\n')}`);
  // The last is React Native closing the whole app's screen over a fault in one view: it stays running, and black.
  if (/FATAL EXCEPTION|Fatal signal|ANR in com\.swolemcp|handleHostException/.test(log)) process.exitCode = 1;
}
