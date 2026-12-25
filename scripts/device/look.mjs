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
  await show('library', '/library', /^Templates$/);
  await show('new-timer', '/workout/timer-edit', /^Mode$/);
  tap(await find(/^Name$/, { kind: 'EditText' }));
  await wait(1500);
  picture('typing');
  await show('timer', '/workout/timer-edit', /^Mode$/);
  tap(await find(/^Mode: /));
  await wait(1200);
  picture('dropdown');
  tap(await find(/^Stopwatch$/));
  await wait(900);
  tap(await find(/^Lead-in time: /));
  await wait(1500);
  picture('wheels');
  await show('food', '/diet/food', /^Values$/);
  await down('number-boxes', 0.45);
  await show('exercise-new', '/exercise/edit', /^Main$/);
  await down('exercise-new-lower', 0.45);
  await show('routine-new', '/routine/edit', /^Repeats$/);
  await down('routine-new-lower', 0.45);
  await show('progression', '/exercise/progression?id=cat-bench', /^Next session$/);
  await show('sleep', '/sleep/day', /^Sleep, /);
  await show('body', '/body', /^Weight$/);
  await show('food-day', '/diet/day', /^Food, /);
  await show('log-food', '/diet/log', /^Log food, /);
});
