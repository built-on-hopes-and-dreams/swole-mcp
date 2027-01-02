/**
 * Log food with foods picked, at 360 dp and on a narrow phone read with large text: what waits stands on a solid bar of one height with
 * 1 or 15 foods, nothing of the list shows through it, the list's last row scrolls clear of it, a result can be reached between the bar
 * and the phone's keyboard, and one food is as easy to take out as one of many. Leaves the day as it was.
 *   node scripts/device/log-food.mjs <folder for the pictures>
 */
import { H, W, carry, density, densityFor, dp, drag, find, go, like, picture, seen, sh, showsThrough, sized, tap, type, use, wait, words } from './phone.mjs';

const LOG = /^Log to /;
const ADD = /^Add .+ of .+/;
const expect = (ok, why) => {
  if (!ok) throw new Error(`${why}. On the screen: ${words()}`);
};
/** The bar: its button, what it says, and its top edge (its own space of 16 dp over the button). */
const bar = async (of) => {
  const button = await find(LOG);
  const says = seen().find((n) => n.says && of.test(n.says));
  expect(says, `the bar doesn't say ${of}`);
  return { button, says, top: Math.min(button.y0, says.y0) - dp(16) };
};
/** Foods whose plus a finger reaches: the phone also names those the bar hides, and those gone up behind the search. */
const reach = (top) => {
  const now = seen();
  // The list starts under what stands above it: the chips, or while something is typed the search alone.
  const head = Math.max(...now.filter((n) => n.kind.includes('EditText') || /^(Scan|Describe|Quick add)$/.test(n.says || n.text)).map((n) => n.y1));
  // One that scrolled up out of the list has its lower edge above its upper one.
  return now.filter((n) => like(ADD)(n) && n.y1 < top && n.y0 >= head && n.y1 - n.y0 > dp(24));
};
const slide = (from, to) => drag(W * 0.1, H * from, W * 0.1, H * to, 700);
const back = async () => {
  sh('input', 'keyevent', '4');
  await wait(1500);
};

await use(async () => {
  const faults = [];
  const solid = async (name, of, move) => {
    picture(name);
    faults.push(...(await showsThrough(of, move)).map((w) => `${name}: ${w}`));
  };
  const own = density();
  const text = sh('settings', 'get', 'system', 'font_scale').trim();
  try {
    sh('wm', 'density', String(densityFor(360)));
    await wait(4000);
    go('/diet/log');
    tap(await find(ADD, { ms: 90_000 }));
    await find(LOG);
    await wait(800);
    const lone = seen().find(like(/^Remove /));
    expect(lone, 'a lone food has no cross of its own');
    const one = await bar(/^Remove /);
    await solid('one-food', /^Remove |^Log to /, () => slide(0.62, 0.55));
    const inBar = () => seen().filter((n) => n.text.trim() && n.y1 > one.top && n.y0 < one.button.y1);
    const place = (n) => `${n.text}${n.x0},${n.y0}`;
    const first = new Set(inBar().map(place));

    // Until the list no longer moves: its last words stand above the bar.
    let moved = 0;
    for (let before = '', i = 0; i < 60; i++) {
      const now = seen().map((n) => `${n.text}${n.y0}`).join();
      if (now === before) break;
      if (before) moved++;
      before = now;
      slide(0.65, 0.4);
      await wait(1200);
    }
    expect(moved > 1, 'the list does not scroll');
    picture('the-list-s-end');
    // What stood there before the list moved, and still does, is the bar's own.
    const under = inBar().filter((n) => !first.has(place(n)));
    expect(!under.length, `the list ends under the bar: ${under.map((n) => n.text).join(', ')}`);

    // Fifteen different ones: those the list has, then what is found. How many wait is what the bar says, never how often it was tapped.
    const count = () => {
      const says = seen().map((n) => n.says).find((x) => /^\d+ foods, |^Remove /.test(x ?? ''));
      return /^\d/.test(says ?? '') ? parseInt(says, 10) : 1;
    };
    const nameOf = (r) => r.says.replace(/^Add .+? of /, '');
    const picked = new Set([lone.says.replace(/^Remove /, '')]);
    const pickFrom = async () => {
      for (;;) {
        // Read anew for each: the bar changes with the second food, and a list may move.
        const r = reach(one.top).find((n) => !picked.has(nameOf(n)));
        const had = count();
        if (!r || had >= 15) return;
        picked.add(nameOf(r));
        tap(r);
        for (let i = 0; i < 8 && count() !== had + 1; i++) await wait(500);
        if (count() !== had + 1) faults.push(`${nameOf(r)} at ${r.x0},${r.y0} to ${r.x1},${r.y1} was tapped and the bar still says ${count()}`);
      }
    };
    await pickFrom();
    for (const what of ['rice', 'chicken', 'milk', 'bread', 'egg', 'dal']) {
      if (count() >= 15) break;
      await type(0, what);
      await wait(4000);
      for (let i = 0; i < 3 && count() < 15; i++) {
        await pickFrom();
        slide(0.62, 0.42);
        await wait(1200);
      }
      picture(`picked-with-${what}`);
      console.log(`with ${what}: ${count()} foods`);
    }
    await find(/^15 foods, /);
    await wait(800);
    const many = await bar(/^15 foods, /);
    expect(many.button.y0 === one.button.y0 && many.button.y1 === one.button.y1, `the bar grew with the foods: from ${one.button.y0} to ${many.button.y0}`);
    await solid('fifteen-foods', /^15 foods, |^Log to /, () => slide(0.45, 0.55));

    tap(many.says);
    await find(/^Remove .+, .+/);
    await wait(1200);
    picture('fifteen-opened');
    tap(seen().find(like(/^Remove .+, .+/)));
    await wait(1000);
    await back();
    await find(/^14 foods, /);

    // With the phone's own keyboard up, as a user has it.
    const typed = async (picked, slides = false) => {
      sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1');
      try {
        await type(0, 'chicken soup');
        await wait(4000);
        picture(picked);
        const { button, top } = await bar(/^\d+ foods, /);
        expect(button.y1 < H * 0.8, `${picked}: the bar did not rise with the keyboard`);
        // The list had been scrolled for the search before: another search starts at its first result.
        const head = seen().find(like(/^Results$/));
        expect(head && head.y0 > H * 0.1 && head.y1 > head.y0, `${picked}: the list does not start at its first result`);
        let within = reach(top).length;
        // With large text on a narrow phone there is room for part of a row: a slide of the finger brings one between.
        if (!within && slides) {
          carry(W * 0.1, H * 0.485, H * 0.41);
          await wait(1200);
          picture(`${picked}-slid`);
          within = reach((await bar(/^\d+ foods, /)).top).length;
        }
        expect(within, `${picked}: no result can be reached between the search and the bar`);
      } finally {
        sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '0');
      }
    };
    await typed('typing');
    await sized(densityFor(320), '1.3');
    // The phone draws the app anew, at times from its start: Log food is opened again then, and some foods are picked again.
    if (!seen().some(like(LOG))) {
      go('/diet/log');
      await find(/^Log food/, { ms: 30_000 });
      await type(0, 'rice');
      await find(ADD, { ms: 30_000 });
      await wait(1500);
      // Two of them, each read anew: the bar that comes with the first hides what stood there, and a long name leaves room for one.
      const names = new Set();
      for (let i = 0; i < 8 && names.size < 2; i++) {
        const r = seen().find((n) => like(ADD)(n) && n.y1 < H * 0.75 && n.y0 > H * 0.25 && n.y1 - n.y0 > dp(24) && !names.has(nameOf(n)));
        if (r) {
          tap(r);
          names.add(nameOf(r));
        } else slide(0.62, 0.45);
        await wait(1200);
      }
    }
    await find(/^\d+ foods, /);
    await wait(1000);
    await typed('typing-narrow-large-text', true);
    // The keyboard goes with its setting: a Back would leave the page, and what was picked with it.
    await wait(2000);

    // All taken out again, and then one with a long name alone.
    const left = await find(/^\d+ foods, /);
    tap(left);
    await find(/^Remove .+, .+/);
    await wait(1200);
    for (let n = parseInt(left.says, 10); n > 0; n--) {
      await find(/^Remove .+, .+/, { once: true });
      // The sheet's own, not the bar's behind it, which with one food left has a Remove too: the last one drawn.
      tap(seen().filter(like(/^Remove .+, .+/)).at(-1));
      await wait(500);
    }
    await wait(1500);
    expect(!seen().some(like(LOG)), 'the bar stands there with nothing picked');
    const rows = seen().filter((n) => like(ADD)(n) && n.y1 < H * 0.8 && n.y0 > H * 0.2);
    expect(rows.length, 'no food can be reached');
    tap(rows.reduce((a, b) => (a.says.length > b.says.length ? a : b)));
    await find(LOG);
    await wait(800);
    await solid('long-name-narrow-large-text', /^Remove |^Log to /, () => slide(0.6, 0.5));

    tap(await find(LOG));
    tap(await find(/^Undo/i));
    await wait(1500);
  } finally {
    sh('wm', 'density', String(own));
    sh('settings', 'put', 'system', 'font_scale', /^[\d.]+$/.test(text) ? text : '1.0');
  }
  if (faults.length) throw new Error(`Log food's bar:\n${faults.join('\n')}`);
});
