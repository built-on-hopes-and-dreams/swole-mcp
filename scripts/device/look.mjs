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
  await down('dashboard-scrolled', 0.45);
  await show('new-timer', '/workout/timer-edit', /^Mode$/);
  tap(await find(/^Mode: /));
  await wait(6000);
  picture('dropdown');
  tap(await find(/^Timer$/));
  await wait(900);
  await show('food-day', '/diet/day', /^Food, /);
  await show('food', '/diet/food', /^Values$/);
  await down('number-boxes', 0.45);
  await show('log-food', '/diet/log', /^Log food, /);
  await show('progression', '/exercise/progression?id=cat-bench', /^Next session$/);
  await show('exercise', '/exercise/cat-bench', /^About$/);
  await down('exercise-lower', 0.55);
  await show('exercises', '/library/exercises', /^Exercises$/);
  await show('start', '/workout/start', /^Start a workout$/);
  await show('checkin', '/sleep/checkin', /^How rested$/);
  await show('privacy', '/social/privacy', /^Privacy$/);
  await down('privacy-lower', 0.55);
  await show('your-profile-lifestyle', '/profile/lifestyle', /^Lifestyle$/);
  await down('lifestyle-lower', 0.55);
  await show('sites', '/profile/sites', /^Measurements$/);
  await show('meal-slots', '/profile/meal-slots', /^Meal slots$/);
  await show('agents', '/profile/agents', /^Connected agents$/);
  await show('data', '/profile/data', /^Your data$/);
  await show('attributions', '/profile/attributions', /^Attributions$/);
  await show('workouts', '/progress/workouts', /^Workouts$/);
  tap(await find(/Push day/));
  await wait(4000);
  picture('workout');
  await down('workout-lower', 0.6);
  await show('progress', '/progress', /^Progress$/);
  await show('lifestyle', '/lifestyle', /^Lifestyle$/);
  await show('search-people', '/social/search', /^Find people$/);
});
