/**
 * The screens whose look is being settled, on a connected emulator (.github/workflows/look.yml). Changing what
 * is listed here and pushing takes the pictures; `settings.mjs` and the other rounds check the finished thing.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { H, W, drag, find, go, picture, sh, tap, use, wait } from './phone.mjs';

const show = async (name, path, what) => {
  go(path);
  // One screen that isn't there costs its own picture, not the rest.
  await find(what).catch((e) => {
    console.log(e.message);
    process.exitCode = 1;
  });
  await wait(1500);
  picture(name);
};
/** The page a little further down, so something is under the glass. */
const down = async (name, by) => {
  drag(W * 0.03, H * 0.75, W * 0.03, H * (0.75 - by), 700);
  await wait(1500);
  picture(name);
};

/** A close look at the strip of the screen around something. */
const close = (name, n, over = 0.02, high = 0.14) => picture(name, undefined, [0, Math.max(0, n.y0 - H * over), W, H * high]);

await use(async () => {
  picture('dashboard');
  await show('library', '/library', /^Templates$/);
  await wait(5000); // the photos
  picture('library-photos');
  await show('network', '/network', /^Find people$/);
  await wait(3000);
  picture('network-photos');
  await show('lifestyle', '/lifestyle', /^Food$/);
  await show('progress', '/progress', /^Training$/);
  await down('progress-lower', 0.4);
  await show('new-timer', '/workout/timer-edit', /^Mode$/);
  tap(await find(/^Name$/, { kind: 'EditText' }));
  await wait(2500);
  sh('input', 'keyevent', '4');
  await wait(1500);
  close('close-field', await find(/^Mode: /), 0.03, 0.16);
  tap(await find(/^Mode: /));
  await wait(6000);
  picture('dropdown');
  close('close-dropdown', await find(/^Stopwatch$/), 0.03, 0.16);
  tap(await find(/^Timer$/));
  await wait(900);
  tap(await find(/^Lead-in time: /));
  await wait(2500);
  picture('wheels-short');
  sh('input', 'keyevent', '4');
  await wait(900);
  tap(await find(/^Goal: /));
  await wait(2500);
  picture('wheels');
  sh('input', 'keyevent', '4');
  await wait(900);
  await show('food-day', '/diet/day', /^Food, /);
  tap(await find(/^(Previous day|Day before)/i));
  await wait(2000);
  picture('food-yesterday');
  await show('exercises', '/library/exercises', /^Exercises$/);
});
