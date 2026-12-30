/**
 * In a running workout, the sheet its Timer button opens: every way to time, a quick pick, and the timer it starts, on a phone as
 * wide as most (360 dp; the emulator has 411) and on a narrow one read with large text. Returns what is wrong, the words cut
 * off at the phone's edge first of all.
 */
import { find, go, like, pastEdges, picture, seen, sh, tap, wait, words } from './phone.mjs';

const SIZES = [
  { name: 'usual', density: '480', text: '1.0' }, // 1080 px across: 360 dp
  { name: 'narrow', density: '540', text: '1.3' }, // 320 dp
];
/** Android draws the app anew at another size, from the address it was last opened with. */
const size = async (density, text) => {
  sh('wm', 'density', density);
  sh('settings', 'put', 'system', 'font_scale', text);
  await wait(4000);
  go('/workout/active');
  await wait(2500);
};

/** `then`: more to look at on each of the two phones, by its name. */
export async function timerSheet(then) {
  const faults = [];
  const usual = sh('wm', 'density').match(/(\d+)\s*$/)[1];
  try {
    for (const { name, density, text } of SIZES) {
      const whole = (what, title, screen) => faults.push(...pastEdges(title, screen).map((w) => `${name}, ${what}: cut off or about to be: ${w}`));
      await size(density, text);
      tap(await find(/^Start a timer$/));
      for (const mode of ['Countdown', 'Stopwatch', 'My timers']) {
        tap(await find(new RegExp(`^${mode}$`)));
        await wait(1500);
        picture(`timer-${name}-${mode.toLowerCase().replace(' ', '-')}`);
        whole(mode, /^Timer$/);
      }
      tap(await find(/^Countdown$/));
      await wait(800);
      tap(await find(/^10:00$/));
      await wait(1500);
      picture(`timer-${name}-10-minutes`);
      tap(await find(/^Start$/));
      await wait(2000);
      // Whatever it takes this slow phone to read the screen, ten minutes are not over.
      const runs = await find(/^Open timer, /);
      if (!/, (10:00|\d:\d\d)$/.test(runs.says)) faults.push(`${name}: a countdown of 10:00 reads "${runs.says}"`);
      tap(runs);
      await wait(4000);
      picture(`timer-${name}-running`);
      // One look for all of it: while the ring moves, a look can take this phone four minutes, and three are longer than the countdown.
      const running = seen();
      whole('running', /^Countdown$/, running);
      const stop = running.find(like(/^Stop timer$/));
      if (!stop) throw new Error(`the running timer has no Stop. On the screen: ${words()}`);
      tap(stop);
      await wait(1500);
      await then?.(name);
    }
  } finally {
    await size(usual, '1.0');
  }
  return faults;
}
