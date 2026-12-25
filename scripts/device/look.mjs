/**
 * The screens whose look is being settled, on a connected emulator (.github/workflows/look.yml). Changing what
 * is listed here and pushing takes the pictures; `settings.mjs` and the other rounds check the finished thing.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { H, W, drag, find, go, picture, sh, tap, use, wait } from './phone.mjs';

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

/** A close look at the strip of the screen around something. */
const close = (name, n, over = 0.02, high = 0.14) => picture(name, undefined, [0, Math.max(0, n.y0 - H * over), W, H * high]);

await use(async () => {
  picture('dashboard');
  close('close-switch', await find(/^7 days$/), 0.03);
  await show('library', '/library', /^Templates$/);
  await show('new-timer', '/workout/timer-edit', /^Mode$/);
  tap(await find(/^Name$/, { kind: 'EditText' }));
  await wait(2500);
  close('close-input', await find(/^Name$/, { kind: 'EditText' }));
  tap(await find(/^Mode: /));
  await wait(6000);
  picture('dropdown');
  close('close-dropdown', await find(/^Stopwatch$/), 0.03, 0.16);
  tap(await find(/^Timer$/));
  await wait(900);
  tap(await find(/^Lead-in time: /));
  await wait(2500);
  picture('wheels');
  sh('input', 'keyevent', '4');
  await wait(900);
  await show('lifestyle', '/lifestyle', /^Food$/);
  await down('lifestyle-lower', 0.45);
  await show('food-day', '/diet/day', /^Food, /);
  await show('food', '/diet/food', /^Values$/);
  await down('number-boxes', 0.45);
  await show('log-food', '/diet/log', /^Log food, /);
  await show('sleep', '/sleep/day', /^Sleep, /);
  await show('body', '/body', /^Weight$/);
  await down('body-lower', 0.5);
  await show('progression', '/exercise/progression?id=cat-bench', /^Next session$/);
  await show('exercise', '/exercise/cat-bench', /^About$/);
  await down('exercise-lower', 0.55);
  await show('exercises', '/library/exercises', /^Exercises$/);
  await show('start', '/workout/start', /^Start a workout$/);
  await show('checkin', '/sleep/checkin', /^How rested$/);
  await show('privacy', '/social/privacy', /^Privacy$/);
  await down('privacy-lower', 0.55);
  await show('lifestyle-settings', '/profile/lifestyle', /^Lifestyle$/);
  await down('lifestyle-settings-lower', 0.55);
  await show('sites', '/profile/sites', /^Measurements$/);
  await show('meal-slots', '/profile/meal-slots', /^Meal slots$/);
  await show('agents', '/profile/agents', /^Connected agents$/);
  await show('data', '/profile/data', /^Your data$/);
  await show('attributions', '/profile/attributions', /^Attributions$/);
  await show('progress', '/progress', /^Progress$/);
  await show('workouts', '/progress/workouts', /^Workouts$/);
  tap(await find(/Push day/));
  await wait(4000);
  picture('workout');
  await down('workout-lower', 0.6);
  await show('search-people', '/social/search', /^Find people$/);
});
