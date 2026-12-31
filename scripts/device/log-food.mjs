/**
 * Log food with foods picked, at 360 dp and on a narrow phone read with large text: what waits stands on a solid bar of one height with
 * 1 or 15 foods, nothing of the list shows through it, the list's last row scrolls clear of it, one search result at least stands between
 * the bar and the phone's keyboard, and one food is as easy to take out as one of many. Leaves the day as it was.
 *   node scripts/device/log-food.mjs <folder for the pictures>
 */
import { H, W, density, densityFor, dp, drag, find, go, like, picture, runsOut, seen, sh, showsThrough, tap, type, use, wait, words } from './phone.mjs';

const LOG = /^Log to /;
const ADD = /^Add .+ of .+/;
const expect = (ok, why) => {
  if (!ok) throw new Error(`${why}. On the screen: ${words()}`);
};
const bar = async () => {
  const button = await find(LOG);
  return { button, top: button.y0 - dp(12) };
};
/** Foods whose plus a finger reaches: the phone also names those the bar hides. */
const reach = (top) => seen().filter((n) => like(ADD)(n) && n.y1 < top && n.y0 > H * 0.2);
const slide = (by) => drag(W * 0.02, H * 0.6, W * 0.02, H * (0.6 - by), 700);
const back = async () => {
  sh('input', 'keyevent', '4');
  await wait(1500);
};

await use(async () => {
  const faults = [];
  const check = async (name, move = () => slide(0.07)) => {
    picture(name);
    faults.push(...runsOut().map((w) => `${name}: ${w}`), ...(await showsThrough(move)).map((w) => `${name}: ${w}`));
  };
  const own = density();
  try {
    sh('wm', 'density', String(densityFor(360)));
    await wait(4000);
    go('/diet/log');
    const first = await find(ADD, { ms: 90_000 });
    tap(first);
    const one = await bar();
    await wait(800);
    await check('one-food');
    expect(seen().some(like(/^Remove /)), 'a lone food has no cross of its own');

    // Until the list no longer moves: its last words stand above the bar.
    for (let before = '', i = 0; i < 40; i++) {
      const now = seen().map((n) => `${n.text}${n.y0}`).join();
      if (now === before) break;
      before = now;
      slide(0.45);
      await wait(1200);
    }
    picture('the-list-s-end');
    const last = Math.max(...seen().filter((n) => n.text.trim() && n.y1 > n.y0 && n.x1 < W * 0.8 && n.y1 < one.button.y0 - 2).map((n) => n.y1));
    const under = seen().filter((n) => like(ADD)(n) && n.y1 > one.top);
    expect(!under.length && last < one.top, 'the last row of the list ends under the bar');

    for (let n = 1; n < 15; ) {
      const rows = reach(one.top);
      expect(rows.length, 'no food can be reached above the bar');
      for (const r of rows) if (n < 15) {
        tap(r);
        n++;
        await wait(350);
      }
    }
    await find(/^15 foods\b/);
    await wait(800);
    const many = await bar();
    expect(many.button.y0 === one.button.y0 && many.button.y1 === one.button.y1, `the bar grew with the foods: from ${one.button.y0} to ${many.button.y0}`);
    await check('fifteen-foods', () => drag(W * 0.02, H * 0.45, W * 0.02, H * 0.55, 700));

    tap(await find(/^15 foods, /));
    await wait(2000);
    picture('fifteen-opened');
    tap((await find(/^Remove .+, .+/)));
    await wait(1000);
    await back();
    await find(/^14 foods\b/);

    // With the phone's own keyboard up, as a user has it.
    sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1');
    try {
      await type(0, 'chicken soup');
      await wait(4000);
      picture('typing-with-foods-picked');
      const lifted = await bar();
      expect(lifted.button.y1 < many.button.y0, 'the bar did not rise with the keyboard');
      expect(reach(lifted.top).length, 'no result can be reached between the search and the bar');
    } finally {
      sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '0');
    }
    await back();

    // One food with a long name, on a narrow phone with large text.
    if (!seen().some(like(LOG))) go('/diet/log');
    tap(await find(/^14 foods, /));
    await wait(2000);
    for (let n = 14; n > 0; n--) {
      tap(seen().find(like(/^Remove .+, .+/)));
      await wait(500);
    }
    await wait(1500);
    expect(!seen().some(like(LOG)), 'the bar stands there with nothing picked');
    sh('wm', 'density', String(densityFor(320)));
    sh('settings', 'put', 'system', 'font_scale', '1.3');
    await wait(4000);
    if (!seen().some(like(ADD))) go('/diet/log');
    await find(ADD, { ms: 60_000 });
    const rows = seen().filter((n) => like(ADD)(n) && n.y1 < H * 0.8 && n.y0 > H * 0.2);
    tap(rows.reduce((a, b) => ((a.says || a.text).length > (b.says || b.text).length ? a : b)));
    await find(LOG);
    await wait(800);
    await check('narrow-large-text', () => drag(W * 0.02, H * 0.7, W * 0.02, H * 0.6, 700)).catch((e) => faults.push(`narrow: ${e.message}`));

    tap(await find(LOG));
    tap(await find(/^Undo$/i));
    await wait(1500);
  } finally {
    sh('wm', 'density', String(own));
    sh('settings', 'put', 'system', 'font_scale', '1.0');
  }
  if (faults.length) throw new Error(`Log food's bar:\n${faults.join('\n')}`);
});
