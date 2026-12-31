/**
 * The tabs' floating pill (ADR 0106) and the 3D body's way back (ADR 0067): the pill goes on the way down a page and comes back on the way
 * up, at the top, in another tab and after a page over it; what's lit is the open tab, however often it is tapped; a tap on it goes to the
 * top; a running workout stays in view and goes down into the pill's place. With the phone's swipe bar and with its three buttons.
 *   node scripts/device/tab-pill.mjs <folder for the pictures>
 */
import { drag, find, go, H, like, open, picture, scrollTo, seen, sh, tap, use, W, wait, words } from './phone.mjs';

const NAMES = ['Network', 'Lifestyle', 'Dashboard', 'Progress', 'Library'];
const named = (name) => (n) => new RegExp(`^${name}(, \\d+ new)?$`).test(n.says) && n.y0 > H * 0.7 && n.y1 <= H;
const tabs = () => {
  const now = seen();
  return NAMES.map((name) => now.find(named(name))).filter(Boolean);
};
const faults = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok' : 'FAULT'}: ${what}`);
  if (!ok) {
    faults.push(what);
    picture(`fault-${faults.length}`);
    console.log(words().slice(0, 700));
  }
};
const lit = (name, when) => {
  const now = tabs().filter((n) => n.selected).map((n) => n.says.split(',')[0]);
  check(now.join() === name, `${when}: ${name} is lit (${now.join() || 'nothing'})`);
};
const down = (by = 0.4, ms = 700) => drag(W * 0.03, H * 0.7, W * 0.03, H * (0.7 - by), ms);
const up = (by = 0.2, ms = 700) => drag(W * 0.03, H * 0.4, W * 0.03, H * (0.4 + by), ms);
const press = async (name) => {
  const n = tabs().find(named(name));
  if (!n) throw new Error(`no ${name} tab to tap. On the screen: ${words()}`);
  tap(n);
};
const back = async () => {
  sh('input', 'keyevent', '4');
  await wait(1500);
};

async function pill(kind) {
  go('/');
  await wait(2500);
  check(tabs().length === 5, `${kind}: five tabs at the top of a page`);
  const wide = tabs().map((n) => n.x1 - n.x0);
  check(Math.max(...wide) - Math.min(...wide) <= 3, `${kind}: five of one width (${wide.join(', ')})`);
  picture(`${kind}-1-top`);
  down();
  await wait(1200);
  check(tabs().length === 0, `${kind}: gone on the way down`);
  picture(`${kind}-2-down`);
  up(0.1);
  await wait(1200);
  check(tabs().length === 5, `${kind}: back on the way up`);
  picture(`${kind}-3-up`);
}

await use(async () => {
  await wait(3000);
  await pill('swipe-bar');
  sh('cmd', 'overlay', 'enable-exclusive', '--category', 'com.android.internal.systemui.navbar.threebutton');
  await wait(4000);
  open();
  await wait(2500);
  await pill('three-buttons');
  const bar = Math.round(tabs()[0].y);

  // The light: tapped again, after another tab, after a page over it, after the app was away.
  for (const [when, first] of [
    ['tapped again', async () => {}],
    ['after Library', async () => { await press('Library'); await wait(1500); lit('Library', 'opened'); }],
    ['after two quick taps', async () => { await press('Progress'); await press('Library').catch(() => {}); await wait(300); }],
    ['after a page over it', async () => { go('/exercise/cat-bench'); await wait(2500); await back(); }],
    ['after being away', async () => { sh('input', 'keyevent', '3'); await wait(2000); open(); await wait(2500); }],
  ]) {
    await first();
    if (!tabs().length) await up(0.15);
    await wait(600);
    for (let i = 0; i < 3; i++) {
      await press('Dashboard');
      await wait(i ? 900 : 1500);
      lit('Dashboard', `${when}, tap ${i + 1}`);
    }
  }

  // Another tab shows it, whatever the page before had done, and a tap on the open tab goes to the top.
  go('/');
  await wait(1500);
  down();
  await wait(1000);
  check(tabs().length === 0, 'gone before another tab opens');
  go('/progress');
  await wait(2500);
  check(tabs().length === 5, 'there in another tab');
  down(0.45);
  down(0.45);
  await wait(1000);
  // A small way up from the page's foot is enough.
  const places = () => new Map(seen().filter((n) => n.text).map((n) => [n.text, n.y0]));
  const before = places();
  up(0.05);
  await wait(1000);
  const after = places();
  const moved = Math.max(0, ...[...after].map(([k, y]) => (before.has(k) ? y - before.get(k) : 0)));
  check(tabs().length === 5, `back after a small way up from the foot (the page moved ${moved} px)`);
  if (!tabs().length) up(0.15);
  await wait(1000);
  await press('Progress');
  await wait(1800);
  const top = seen().map((n) => `${n.text}${n.y0}`).join();
  go('/');
  await wait(1200);
  go('/progress');
  await wait(1500);
  up(0.4);
  await wait(1500);
  check(seen().map((n) => `${n.text}${n.y0}`).join() === top, 'a tap on the open tab goes to the top');

  // Left in full swing: the page that is gone doesn't take the pill with it.
  go('/library');
  await wait(2000);
  for (let i = 0; i < 3; i++) {
    sh(`input swipe ${W * 0.03} ${Math.round(H * 0.75)} ${W * 0.03} ${Math.round(H * 0.25)} 60; am start -a android.intent.action.VIEW -d swole:/// com.swolemcp.app`);
    await wait(2500);
    check(tabs().length === 5, `another tab opened in the middle of a fast scroll, ${i + 1}`);
    up(0.3);
    go('/library');
    await wait(1500);
    up(0.4);
  }
  // Just back, tapped by a finger that moves a little: it opens the tab.
  for (const to of ['Progress', 'Dashboard', 'Progress']) {
    const place = { Progress: 0.7, Dashboard: 0.5 }[to];
    // A slow phone can miss the whole of a quick way up; then there was no pill to tap, and it is done again.
    for (let i = 0; i < 4; i++) {
      down();
      await wait(1200);
      sh(`input swipe ${W * 0.03} ${Math.round(H * 0.4)} ${W * 0.03} ${Math.round(H * 0.5)} ${250 + i * 150}; input swipe ${Math.round(W * place)} ${bar} ${Math.round(W * place) + 6} ${bar + 5} 90`);
      await wait(1500);
      if (tabs().length) break;
      console.log(`${to}: the page did not go up, try ${i + 1}`);
      up(0.3);
      await wait(800);
    }
    lit(to, 'a tap that moves a little, just as the pill is back');
  }

  // The foot of every page clears the pill.
  for (const path of ['/', '/lifestyle', '/progress', '/library', '/network']) {
    go(path);
    await wait(2500);
    for (let i = 0; i < 9; i++) drag(W * 0.03, H * 0.8, W * 0.03, H * 0.2, 250);
    await wait(1500);
    up(0.08, 400);
    await wait(1000);
    const row = tabs();
    picture(`foot-of${path.replace('/', '-') || '-'}`);
    check(row.length === 5, `${path}: there near its foot, or on a page too short to scroll`);
  }

  // The 3D body.
  go('/');
  await wait(1500);
  // From the top, whatever the check of its foot left.
  for (let i = 0; i < 8; i++) drag(W * 0.03, H * 0.3, W * 0.03, H * 0.8, 200);
  await wait(1500);
  const title = await scrollTo(/^Muscles trained$/, 0.25, 0.45);
  await wait(4000);
  // The thighs: a tap there once left legs at the side of the card, with nothing that said how to get back.
  sh('input', 'tap', String(Math.round(W * 0.46)), String(Math.round(title.y1 + H * 0.29)));
  const whole = await find(/^Whole body$/, { ms: 8000 }).catch(() => null);
  await wait(1200);
  picture('body-close');
  check(!!whole, 'close on a muscle, there is a way back to the whole body');
  if (whole) {
    tap(whole);
    await wait(1500);
    picture('body-whole');
    check(!seen().some(like(/^Whole body$/)), 'the whole body again');
  }

  // A running workout goes down into its place and stays in view.
  go('/workout/start');
  tap(await find(/^Empty workout$/));
  const started = await find(/^(Start workout|End)$/i, { ms: 20_000 });
  if (/start/i.test(started.text || started.says)) tap(started);
  await wait(2500);
  // Home says so with its own button; every other tab has the bar.
  go('/library');
  await wait(2500);
  up(0.4);
  await wait(1500);
  const running = () => seen().find((n) => /^Resume /.test(n.says) && n.y0 > H * 0.6 && n.y1 <= H);
  const stood = running();
  picture('workout-1-top');
  down();
  await wait(1300);
  const low = running();
  picture('workout-2-down');
  check(!!stood && !!low && low.y0 > stood.y0 + H * 0.04 && low.y1 < H, `a running workout goes down into the pill's place (${stood?.y0} to ${low?.y0} of ${H})`);
  go('/workout/active');
  await wait(1500);
  tap(await scrollTo(/^Workout options$/));
  tap(await find(/^Cancel workout$/));
  tap(await find(/^Discard$/));
  await wait(2000);

  for (const name of ['Atlas', 'Ronin', 'Obsidian']) {
    go('/profile/themes');
    tap(await scrollTo(new RegExp(`^${name}$`), 0.45, 0.99));
    await wait(1500);
    go('/');
    await wait(2500);
    picture(`${name}-1-top`);
    down();
    await wait(1200);
    picture(`${name}-2-down`);
    up(0.1);
    await wait(1200);
    picture(`${name}-3-up`);
  }
  go('/profile/themes');
  tap(await scrollTo(/^Volt$/, 0.45, 0.99));
  sh('cmd', 'overlay', 'enable-exclusive', '--category', 'com.android.internal.systemui.navbar.gestural');
  await wait(3000);
});
if (faults.length) {
  console.log(`FAULTS:\n${faults.join('\n')}`);
  process.exitCode = 1;
}
