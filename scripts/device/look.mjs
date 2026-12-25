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
  await down('dashboard-scrolled-more', 0.45);
  await show('library', '/library', /^Templates$/);
  await down('library-scrolled', 0.45);
  await show('progress', '/progress', /^Workouts$/);
  await down('progress-scrolled', 0.45);
  await show('lifestyle', '/lifestyle', /^Food$/);
  await down('lifestyle-scrolled', 0.45);
  await show('network', '/network', /^Network$/);
  await show('account', '/profile/account', /^Username is locked/);
  tap(await find(/^Display name$/, { kind: 'EditText' }));
  await wait(1200);
  picture('account-typing');
  await show('profile', '/profile', /^Units$/);
  await show('units', '/profile/units', /^Metric$/);
  await show('measure', '/body/measure', /^Weight \(/);
  await down('measure-scrolled', 0.24);
  await show('timer', '/workout/timer-edit', /^It counts$/i);
  await show('lifestyle-settings', '/profile/lifestyle', /^Meal slots$/);
  await down('lifestyle-settings-scrolled', 0.3);
});
