/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { H, W, drag, find, go, like, picture, seen, sh, tap, type, use, wait } from './phone.mjs';

const back = () => sh('input', 'keyevent', '4');
const press = async (what) => {
  tap(await find(what));
  await wait(1300);
};
const cell = (name) => seen().filter((n) => n.kind.includes('EditText')).findLastIndex(like(name));

await use(async () => {
  go('/profile/themes');
  await press(/^Orchid$/);
  const list = async (name) => {
    await find(/^Search exercises$/);
    await wait(3500);
    picture(name);
  };
  const page = async (path, name) => {
    go(path);
    await wait(6000);
    picture(name);
  };
  await page('/profile/training', 'training');
  await page('/social/privacy', 'privacy');
  await page('/profile/health', 'health');
  await page('/profile/agents', 'agents');
  await page('/library/templates', 'templates');
  await page('/diet/targets', 'targets');
  go('/exercise/edit');
  await press(/^Add muscles$/);
  await press(/^Chest$/);
  await press(/^Triceps$/);
  await press(/^Done$/);
  await wait(1500);
  picture('exercise-form');
  back();
  await wait(1500);
  back();
  go('/workout/start');
  await press(/Upper and core$/);
  await press(/^Start workout$/);
  await find(/^End$/);
  await wait(2500);
  await press(/^Superset$/);
  await wait(1500);
  picture('superset-sheet');
  back();
  await wait(1500);
  await press(/^More$/);
  await press(/^Replace exercise$/);
  await list('replace');
  back();
  await wait(1500);
  await press(/^Add( exercise)?$/);
  await list('add');
  // Close: a group's top with its first row, and its last row with its bottom.
  picture('add-close', undefined, [0, H * 0.28, W, H * 0.24]);
  drag(W * 0.5, H * 0.8, W * 0.5, H * 0.45, 600);
  await wait(2500);
  picture('add-further');
  picture('add-further-close', undefined, [0, H * 0.4, W, H * 0.24]);
  await type(cell(/^(Search exercises|Name, muscle)/), 'db chest');
  await wait(3500);
  picture('add-search');
});
