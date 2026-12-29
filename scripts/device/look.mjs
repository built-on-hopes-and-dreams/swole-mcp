/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { find, go, picture, seen, sh, tap, use, wait } from './phone.mjs';

const back = () => sh('input', 'keyevent', '4');
const press = async (what) => {
  tap(await find(what));
  await wait(1300);
};
/** The box that is typed into, by what it says when empty. */
const typed = () => (sh('dumpsys', 'input_method').match(/hintText=(.*?) label=/)?.[1] ?? 'none').slice(0, 20);

// Where the caret goes when a note's tab is left, as it was found on Dec 26: nothing reads the screen in between. Orchid has the fix. The box is let go 2.5 s after the tab's page has changed.
await use(async () => {
  sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1');
  go('/workout/start');
  await press(/Upper and core$/);
  await press(/^Start workout$/);
  await find(/^End$/);
  await wait(2500);
  tap(await find(/^Set 1 done$/));
  await wait(2500);
  for (const theme of ['Orchid', 'Volt']) {
    go('/profile/themes');
    await press(new RegExp(`^${theme}$`));
    go('/workout/active');
    await wait(2500);
    await press(/^Set 1\b.*Options$/);
    await press(/^Set settings$/);
    const perf = await find(/^Performance$/);
    const settings = await find(/^Set settings$/);
    const note = seen().filter((n) => n.kind.includes('EditText')).at(-1);
    let jumps = 0;
    for (let round = 1; round <= 5; round++) {
      tap(note);
      await wait(5000);
      const before = typed();
      tap({ x: perf.x, y: perf.y - 820 });
      const after = [];
      for (let i = 0; i < 8; i++) after.push(typed());
      if (after.some((a) => a !== before)) jumps++;
      console.log(`${theme} ${round}: ${before} then ${[...new Set(after)].join(' > ')}`);
      if (round === 2) picture(`${theme}`);
      tap(settings);
      await wait(3000);
    }
    console.log(`JUMPS ${theme}: ${jumps} of 5`);
    back();
    await wait(1500);
  }
  sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '0');
});
