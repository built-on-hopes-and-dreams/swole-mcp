/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { execFileSync } from 'node:child_process';
import { find, go, picture, seen, sh, tap, use, wait } from './phone.mjs';

const back = () => sh('input', 'keyevent', '4');
const press = async (what) => {
  tap(await find(what));
  await wait(1300);
};

await use(async () => {
  go('/profile/themes');
  await press(/^Orchid$/);
  // How long a sheet takes to come back down once the keyboard goes: pictures alone, since reading the screen slows it.
  // Which box has the caret, and whether the phone counts as touched: only an untouched one hands a lost caret to another box.
  const state = (when) => {
    const boxes = sh('dumpsys', 'activity', 'top').split('\n').filter((l) => /EditText\{\S+ \S+ \.F/.test(l)).map((l) => l.trim());
    const mode = sh('dumpsys', 'window').split('\n').filter((l) => /touch_?mode/i.test(l)).map((l) => l.trim());
    console.log(`state ${when}: ${boxes.join(' ; ') || 'no caret'} | ${mode.join(' ; ')}`);
  };
  const watch = async (name, act) => {
    sh('dumpsys', 'gfxinfo', 'com.swolemcp.app', 'reset');
    act();
    const from = Date.now();
    for (let i = 1; i <= 5; i++) {
      state(`${name} ${i}`);
      const png = execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 28 });
      const at = Date.now() - from;
      picture(`${name}-${i}`, png);
      console.log(`${name} ${i}: ${at} ms`);
    }
    console.log(`${name}: ${sh('dumpsys', 'gfxinfo', 'com.swolemcp.app').match(/Total frames rendered: \d+|(50|90|99)th percentile: \d+ms/g).slice(0, 4).join(', ')}`);
  };
  const hidden = () => /mInputShown=false/.test(sh('dumpsys', 'input_method'));
  sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1');
  const box = () => seen().filter((n) => n.kind.includes('EditText')).at(-1);
  go('/workout/start');
  await press(/Upper and core$/);
  await press(/^Start workout$/);
  await find(/^End$/);
  await wait(2500);
  tap(await find(/^Set 1 done$/));
  await wait(2500);
  await press(/^Set 1\b.*Options$/);
  await press(/^Set settings$/);
  const perf = await find(/^Performance$/);
  const note = box();
  const lifted = { x: perf.x, y: perf.y - 820 };
  for (const how of ['tab', 'tab']) {
    await watch(`${how}-up`, () => tap(note));
    await wait(6000);
    state('typing');
    console.log(`keyboard hidden before: ${hidden()}`);
    await watch(`${how}-down`, () => (how === 'back' ? back() : tap(lifted)));
    console.log(`keyboard hidden after: ${hidden()}`);
    await wait(4000);
    await press(/^Set settings$/);
    await wait(1500);
  }
  sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '0');
});
