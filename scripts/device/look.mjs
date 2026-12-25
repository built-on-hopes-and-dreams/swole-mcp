/**
 * The screens whose look is being settled, on a connected emulator (.github/workflows/look.yml). Changing what
 * is listed here and pushing takes the pictures; `settings.mjs` and the other rounds check the finished thing.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { H, W, drag, find, go, picture, tap, use, wait } from './phone.mjs';

const show = async (name, path, what) => {
  go(path);
  await find(what);
  await wait(1500);
  picture(name);
};
/** The page a little further down, so something is under the glass. */
const down = async (name, by) => {
  drag(W * 0.03, H * 0.75, W * 0.03, H * (0.75 - by), 700);
  await wait(1500);
  picture(name);
};

await use(async () => {
  picture('dashboard');
  await down('dashboard-scrolled', 0.45);
  await show('timer', '/workout/timer-edit', /^Mode$/);
  tap(await find(/^Mode: /));
  await wait(1200);
  picture('timer-mode-open');
  tap(await find(/^Timer$/));
  await wait(900);
  tap(await find(/^Lead-in time: /));
  await wait(1500);
  picture('timer-lead-in-open');
  tap({ x: W / 2, y: H * 0.93 });
  await wait(900);
  picture('timer-set');
  await down('timer-lower', 0.45);
  await show('timers', '/workout/timers', /^New timer$/);
  await show('library', '/library', /^Templates$/);
  await show('food-new', '/diet/food', /^Values$/);
  await down('food-new-lower', 0.45);
  await show('meal', '/diet/meal', /^Name$/);
});
