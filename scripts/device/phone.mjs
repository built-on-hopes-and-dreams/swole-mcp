/**
 * A person's hands and eyes on the installed app on a connected emulator (.github/workflows/device.yml):
 * reads what is on the screen, taps, types, drags, keeps a picture of every step, and fails if the app ends
 * or freezes. `use` runs one round of it: opens the app, signs in the first time, and reads the phone's log at the end.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LIFTER } from './lifter.mjs';

const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });
export const APP = 'com.swolemcp.app';
const adb = (args, o = {}) => execFileSync('adb', args, { maxBuffer: 1 << 28, timeout: 60_000, killSignal: 'SIGKILL', ...o });
export const sh = (...args) => adb(['shell', ...args], { encoding: 'utf8' });
/** Reading a screen that keeps moving can take this emulator longer than any other step. */
export const setUp = () => adb(['push', process.env.LOOK, '/data/local/tmp/look.jar']);
// A timer's ring moves every frame, and the emulator draws each one in software: reading a full screen then has taken over 180 s.
const look = () => adb(['shell', 'CLASSPATH=/system/framework/uiautomator.jar:/data/local/tmp/look.jar', 'app_process', '/', 'Look'], { encoding: 'utf8', timeout: 420_000 });
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const began = Date.now();
export const since = () => Math.round((Date.now() - began) / 1000);
let step = 0;
/** `part`: only this much of the screen, [x, y, width, height] in its own pixels, for a close look. */
export function picture(name, png = adb(['exec-out', 'screencap', '-p']), part) {
  const file = `${String(++step).padStart(2, '0')}-${name}.png`;
  writeFileSync(join(OUT, file), png);
  // A small copy in the log too, so a run can be looked at with nothing but its log (a made-up account; nobody's data).
  const small = execFileSync('cwebp', ['-quiet', '-q', '60', ...(part ? ['-crop', ...part.map((v) => String(Math.round(v)))] : []), '-resize', part ? '720' : '480', '0', join(OUT, file), '-o', '-'], { maxBuffer: 1 << 26 });
  console.log(`picture ${file} data:image/webp;base64,${small.toString('base64')}`);
}

/** A file on the phone. */
export const read = (path) => adb(['exec-out', 'cat', path]);

/** Puts a file of this machine on the phone. */
export const push = (from, to) => adb(['push', from, to]);

/** Everything on the screen that says something: its words and where it is. */
export function seen() {
  for (let i = 0; i < 4; i++) {
    try {
      const xml = look();
      const done = xml.match(/<done nodes="(\d+)" gone="(\d+)" reads="(\d+)" ms="(\d+)"\/>/);
      if (!done) throw new Error(`the screen was not read: ${xml.slice(0, 300)}`);
      if (done[4] > 10_000 || done[3] > 1) console.log(`${since()} s: reading ${done[1]} parts of the screen took ${Math.round(done[4] / 1000)} s, ${done[3]} times over, ${done[2]} missing`);
      const nodes = [...xml.matchAll(/<node [^>]*?>/g)].map(([n]) => {
        const of = (k) => (n.match(new RegExp(` ${k}="([^"]*)"`)) ?? [])[1] ?? '';
        const [x0, y0, x1, y1] = (of('bounds').match(/\d+/g) ?? [0, 0, 0, 0]).map(Number);
        return { text: of('text'), says: of('content-desc'), kind: of('class'), focused: of('focused') === 'true', selected: of('selected') === 'true', checked: of('checked') === 'true', press: of('press') === 'true', in: Number(of('in')), out: Number(of('out')), x0, y0, x1, y1, x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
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
export const words = () => seen().filter((n) => n.text || n.says || n.kind.includes('EditText')).map((n) => `[${n.kind.split('.').pop()}] ${n.text || n.says}`).join(' | ').slice(0, 3000);
/** The processes that go by the app's name, asked again when the phone answers with none: an app that ended stays gone. */
const pids = () => {
  for (let asks = 1; ; asks++) {
    let now = '';
    let why = '';
    try {
      now = sh('pidof', APP).trim();
    } catch (e) {
      why = `exit ${e.status ?? e.signal} ${String(e.stderr ?? '').trim().slice(0, 160)}`;
    }
    if (now) return now.split(/\s+/);
    console.log(`${since()} s: the phone names no process of the app (${why})`);
    if (asks === 4) return [];
    execFileSync('sleep', ['1.5']);
  }
};
let started = '';
/** The app was ended on purpose, or opened anew: the next one is the one to watch. */
export const restarted = () => (started = '');
export function alive(when) {
  const now = pids();
  // The one that was opened must be there still; a process the app splits off for a moment carries its name too.
  if (!now.length || (started && !now.includes(started))) {
    picture('the-app-ended');
    throw new Error(`the app ended (process ${started || 'unknown'}, now ${now.join(' ') || 'none'}): ${when}`);
  }
}
export const like = (what) => (n) => what.test(n.text) || what.test(n.says);
/** Waits for something and for it to stand still: a tap where a sheet still slides past lands on nothing. `once`: it stands already, and a second look would take minutes (a large timer that runs). */
export async function find(what, { ms = 30_000, kind, once = false } = {}) {
  const until = Date.now() + ms;
  // Reading a screen that moves (a running rest) takes ten seconds and more, so time alone doesn't end the search.
  for (let looks = 1; ; looks++) {
    if (started) alive(`waiting for ${what}`);
    const now = () => seen().find((e) => like(what)(e) && (!kind || e.kind.includes(kind)) && e.y1 > e.y0);
    const n = now();
    const again = n && (once ? n : now());
    if (again && again.x === n.x && again.y === n.y) return again;
    if (Date.now() > until && looks >= 4) {
      picture('not-found');
      throw new Error(`${what} never showed. On the screen: ${words()}`);
    }
    if (!n) await wait(700);
  }
}
export const tap = (n) => sh('input', 'tap', String(Math.round(n.x)), String(Math.round(n.y)));
/** Types into the nth box, once it is the one with the caret, and again when the slow phone lost a letter. */
export async function type(nth, text) {
  const box = () => seen().filter((n) => n.kind.includes('EditText'))[nth];
  for (let i = 0; i < 8; i++) {
    const b = box();
    if (b?.focused) {
      if (b.text) sh('input', 'keyevent', '123', ...Array(b.text.length + 2).fill('67'));
      // `input text` writes a space as %s.
      // All at once first; a page that draws slowly loses letters that come faster than any finger: then a few at a time.
      for (const some of i < 3 ? [text] : text.match(/.{1,3}/gs)) {
        sh('input', 'text', some.replaceAll(' ', '%s'));
        if (i >= 3) await wait(500);
      }
      await wait(900);
      // A password shows as dots, as many as there are letters, the last one plain for a moment.
      const got = box()?.text ?? '';
      if (got === text || (got.startsWith('•') && got.length === text.length)) return;
      continue;
    }
    if (b) tap(b);
    await wait(900);
  }
  picture('not-found');
  throw new Error(`text box ${nth + 1} never took what was typed. On the screen: ${words()}`);
}
/**
 * A row taken in the hand (after `hold` seconds), moved and let go. `input swipe` sends moves only until its time is up, each
 * once the app took the one before: on a slow phone that can be none at all, which no finger does. Here every move arrives.
 */
export const carry = (x, y0, y1, hold = 0) => {
  const finger = (what, share) => `input motionevent ${what} ${Math.round(x)} ${Math.round(y0 + (y1 - y0) * share)}`;
  sh([finger('DOWN', 0), `sleep ${hold}`, ...[0.1, 0.4, 0.7, 1].map((s) => finger('MOVE', s)), finger('UP', 1)].join('; '));
};
export const drag = (x0, y0, x1, y1, ms = 300) => sh('input', 'swipe', ...[x0, y0, x1, y1, ms].map((v) => String(Math.round(v))));
/** Its last line is the one in use: a size set by a round comes after the screen's own. */
export const [W, H] = sh('wm', 'size').match(/(\d+)x(\d+)\s*$/).slice(1).map(Number);
/** Pixels to a dp, times 160, now; and what that is on a phone so many dp wide. */
export const density = () => Number(sh('wm', 'density').match(/(\d+)\s*$/)[1]);
export const densityFor = (dpWide) => Math.round((W * 160) / dpWide);
/**
 * The phone at another size, dots to an inch and text. Android then draws the app anew from the address it was last opened with, and one
 * opened meanwhile is lost: so this waits until the same page stands there twice, however slow the phone is.
 */
export async function sized(dots, text) {
  sh('wm', 'density', String(dots));
  sh('settings', 'put', 'system', 'font_scale', text);
  await wait(4000);
  // Without its figures: a running workout counts on.
  const page = () => seen().map((n) => `${n.text}|${n.says}`.replace(/[\d:.]+/g, '')).join();
  for (let before = '', i = 0; i < 20; i++) {
    const now = page();
    if (now && now === before) return;
    before = now;
    await wait(1500);
  }
}
export const dp = (n) => (n * density()) / 160;
/**
 * What an open sheet writes closer to the phone's side edges than any page does (theme `space.md`). The phone reports a word that
 * runs past the edge, or past the box it lies in, as ending there: so one that reaches this far is, or is about to be, cut off.
 * `title`: the sheet's first line, since the page behind it is on the screen too. `screen`: one that was read already.
 */
export function pastEdges(title, screen = seen()) {
  const margin = dp(16) - 1;
  const now = screen.filter((n) => n.text.trim() && n.y1 > n.y0);
  const top = now.findLastIndex(like(title));
  if (top < 0) throw new Error(`no sheet with ${title} at its top. On the screen: ${words()}`);
  // The sheet comes after the page behind it, whose words are its own affair.
  return now.slice(top).filter((n) => (n.x0 < margin || n.x1 > W - margin)).map((n) => `"${n.text}" from ${n.x0} to ${n.x1} of ${W}`);
}
/** The digits behind a number's one place, rolled to the right one (ui/RollingFigure): meant to be longer than what shows them. */
const ROLL = /^0\s1\s2\s3\s/;
/** The words that run out of the card, row or box that holds them, or off the screen. What slides sideways (a shelf, chips) is meant to, and what is typed in moves inside its box. */
// The layout rounds a text's box outwards, up to a pixel at each side, and what holds it to the nearest: two pixels are its rounding, not a cut.
export const runsOut = (screen = seen()) => screen.filter((n) => n.text.trim() && !n.kind.includes('EditText') && !ROLL.test(n.text) && n.y1 > n.y0 && n.out > 2).map((n) => `"${n.text}" by ${n.out} px`);
/** The screen's own pixels, RGBA, a row after another. */
const pixels = () => {
  const raw = adb(['exec-out', 'screencap']);
  const [w, h] = [raw.readUInt32LE(0), raw.readUInt32LE(4)];
  return { w, at: raw.subarray(raw.length - w * h * 4) };
};
/**
 * Whether the bar at the foot (every word that matches `bar`) hides the page that moves under it (`slide`): its whole width, from its highest
 * word or button to its lowest, is drawn the same before and after, while words of the page went by behind it. The phone's list of parts
 * can't tell: it names what a solid bar hides, too. Returns what is wrong, as words.
 */
export async function showsThrough(bar, slide) {
  const parts = () => seen().filter((n) => (n.text.trim() || n.says) && n.y1 > n.y0 && n.x1 > n.x0);
  const key = (n) => `${n.text}|${n.says}|${n.x0},${n.y0},${n.x1},${n.y1}`;
  const before = parts();
  const own = before.filter(like(bar));
  if (!own.length) throw new Error(`no ${bar} at the foot. On the screen: ${words()}`);
  const [top, foot] = [Math.min(...own.map((n) => n.y0)), Math.max(...own.map((n) => n.y1))];
  const a = pixels();
  await slide();
  await wait(2500);
  const now = parts();
  const b = pixels();
  const same = new Set(now.map(key));
  if (own.some((n) => !same.has(key(n)))) throw new Error(`the bar itself moved or changed. On the screen: ${words()}`);
  const was = new Set(before.map(key));
  const behind = [...before.filter((n) => !same.has(key(n))), ...now.filter((n) => !was.has(key(n)))].some((n) => n.y0 < foot && n.y1 > top);
  if (!behind) throw new Error(`nothing of the page went by behind the bar, so nothing can be told. On the screen: ${words()}`);
  let other = 0;
  for (let y = top; y < foot; y++)
    for (let x = 0; x < a.w; x++) {
      const i = (y * a.w + x) * 4;
      if (Math.abs(a.at[i] - b.at[i]) + Math.abs(a.at[i + 1] - b.at[i + 1]) + Math.abs(a.at[i + 2] - b.at[i + 2]) > 24) other++;
    }
  const share = other / (a.w * (foot - top));
  return share > 0.002 ? [`the page shows through ${(share * 100).toFixed(1)}% of the bar`] : [];
}
export async function scrollTo(what, by = 0.45, foot = 0.86) {
  // Until the page no longer moves: how far a drag takes it depends on the page and on how slow the phone is, so a number of drags says nothing.
  let before = '';
  for (let still = 0, i = 0; still < 3 && i < 60; i++) {
    alive(`scrolling to ${what}`);
    const now = seen();
    const n = now.find(like(what));
    if (n && n.y1 < H * foot && n.y0 > H * 0.08) return n;
    const places = now.map((v) => `${v.kind} ${v.y0}`).join();
    still = places === before ? still + 1 : 0;
    before = places;
    // The page is at its end: what stands whole on the screen there can come no higher.
    if (still && n && n.y1 < H * 0.97 && n.y0 > H * 0.08) return n;
    // A drag that the slow phone took for a flick may have gone past it: back by what it stands too high.
    if (n && n.y0 <= H * 0.08) drag(W * 0.1, H * 0.3, W * 0.1, Math.min(H * 0.75, H * 0.42 - n.y0), 900);
    // Seen, but under the page's foot: up into view, whichever way the page was being gone through.
    else drag(W * 0.1, H * 0.7, W * 0.1, H * (0.7 - (n ? Math.abs(by) : by)), 500);
    await wait(500);
  }
  picture('not-found');
  throw new Error(`${what} isn't on the page. On the screen: ${words()}`);
}
/** What the app holds, MB, as the kernel counts it. */
export const memory = () => Number(sh('cat', `/proc/${pids()[0]}/status`).match(/VmRSS:\s+(\d+)/)?.[1] ?? 0) / 1024;

export function open() {
  sh('am', 'start', '-W', '-n', `${APP}/.MainActivity`);
}

/** Goes to a screen of the app by its address. */
export const go = (path) => sh('am', 'start', '-a', 'android.intent.action.VIEW', '-d', `swole://${path}`, APP);

/** Opens the app, signs in when it asks (as `who`), waits for Home, does `round`, and always reads the phone's log. */
export async function use(round, who = LIFTER) {
  try {
    sh('settings', 'put', 'global', 'window_animation_scale', '1');
    // Typed as on a real keyboard, so the one on the screen never covers what is tapped next.
    sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '0');
    // From here on the phone shows no such windows; if the app itself freezes, its log says so.
    sh('settings', 'put', 'global', 'hide_error_dialogs', '1');
    setUp();
    // Android's own sampled memory check loses its way in the UI runtime on an x86_64 emulator and ends the app at its start (docs/ci-cd.md):
    // one process in a hundred million is sampled here. Every other fault still ends the round.
    for (const of of ['app_default', APP]) sh('su', '0', 'setprop', `libc.debug.gwp_asan.process_sampling.${of}`, '100000000');
    adb(['logcat', '-c']);
    // Every round begins with the app opened anew, at Home.
    sh('am', 'force-stop', APP);
    // Said yes to beforehand: the phone's own question would cover the app in the middle of a workout.
    sh('pm', 'grant', APP, 'android.permission.POST_NOTIFICATIONS');
    // The sign-in form, or Home when an earlier round signed in.
    let form = false;
    for (let opens = 1; ; opens++) {
      open();
      for (const until = Date.now() + 120_000; ; ) {
        const now = seen();
        form = now.some(like(/^Create account$/i));
        if (form || now.some(like(/^(Start workout|Start another workout|Resume workout|End)$/i))) break;
        if (Date.now() > until) throw new Error(`the app never opened. On the screen: ${words()}`);
        await wait(700);
      }
      // The app has two seconds to take over its splash screen, said in the log up to that long after the form shows. When it is still
      // busy then, as on this phone just started, Android drops the hand-over at its first step: the app's whole window stays
      // where that animation begins, 20 dp too low, and every tap lands beside its mark.
      await wait(2500);
      if (logged(/Activity transferring splash screen timeout for ActivityRecord\{\S+ \S+ com\.swolemcp\.app/).length < opens) break;
      picture('window-left-too-low');
      if (opens === 3) throw new Error('Android dropped the splash screen three times over');
      // On the run's own page too: seen on every run, it says the app's start has become slower.
      console.log(`::warning::The app was too busy to take over its splash screen (open ${opens}), so its window sat too low; it is opened again`);
      sh('am', 'force-stop', APP);
    }
    started = pids()[0] ?? '';
    if (form) {
      picture('sign-in');
      await type(0, who.email);
      await type(1, who.password);
      tap(await find(/^sign in$/i, { kind: 'Button' }));
    }
    // The first sync, then Home.
    await find(/^(Start workout|Start another workout|Resume workout|End|Not now|Skip|Allow|Don.t allow)$/i, { ms: 240_000 });
    for (let i = 0; i < 4; i++) {
      const asks = seen().find(like(/^(Not now|Skip|Don.t allow|Maybe later)$/i));
      if (!asks) break;
      picture('asks');
      tap(asks);
      await wait(1500);
    }
    await round();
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
    // A fatal exception names its process on the next line; what reads the screen is one of its own, and its end isn't the app's. A fatal signal names its own at its end: the emulator's Bluetooth has them too.
    if (/AndroidRuntime: Process: com\.swolemcp|Fatal signal [^\n]*swolemcp|ANR in com\.swolemcp|handleHostException/.test(log)) process.exitCode = 1;
  }
}

/** The phone's log lines so far that match. */
export const logged = (what) => adb(['logcat', '-d'], { encoding: 'utf8' }).split('\n').filter((l) => what.test(l));

const SERVERS = [3000, 54321, 4000];
/** adb's own connections to this machine's servers: each is one of the app's, and stays open when its way in is closed. */
const stillOpen = (ports = SERVERS) =>
  execFileSync('sudo', ['ss', '-Htnp', 'state', 'established'], { encoding: 'utf8' })
    .split('\n')
    .filter((l) => l.includes('"adb"'))
    .map((l) => l.trim().split(/\s+/))
    .filter((c) => ports.includes(Number(c[3].split(':').at(-1))))
    .map((c) => c[2].split(':').at(-1));
/** Whether the phone can reach one of this machine's servers, with its network up. */
export const reached = (port, on) => {
  adb(on ? ['reverse', `tcp:${port}`, `tcp:${port}`] : ['reverse', '--remove', `tcp:${port}`]);
  if (!on) for (const from of stillOpen([port])) execFileSync('sudo', ['ss', '-K', 'sport', '=', `:${from}`]);
};
/** The phone's connections, all of them: the way to this machine's own servers does not go through its network. */
export const network = (on) => {
  for (const kind of ['wifi', 'data']) sh('svc', kind, on ? 'enable' : 'disable');
  for (const port of SERVERS) adb(on ? ['reverse', `tcp:${port}`, `tcp:${port}`] : ['reverse', '--remove', `tcp:${port}`]);
  if (on) return;
  // What the app has open would go on working: a phone that is offline has none.
  for (const port of stillOpen()) execFileSync('sudo', ['ss', '-K', 'sport', '=', `:${port}`]);
  const left = stillOpen();
  if (left.length) throw new Error(`the phone is not offline: ${left.length} connections are still open`);
};

/** Ends the running workout with nothing kept: the rounds after this one start their own. */
export async function discardWorkout() {
  go('/workout/active');
  await wait(1500);
  // By the page's very edge: a card or a row takes a drag that begins on it for its own.
  const button = () => seen().find((n) => like(/^Workout options$/)(n) && n.y1 < H * 0.9);
  for (let i = 0; i < 20 && !button(); i++) {
    drag(W * 0.04, H * 0.8, W * 0.04, H * 0.2, 250);
    await wait(1200);
  }
  if (!button()) throw new Error(`no Workout options on the page. On the screen: ${words()}`);
  tap(button());
  tap(await find(/^Cancel workout$/));
  tap(await find(/^Discard$/));
  await wait(2000);
}
