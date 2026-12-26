/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { find, go, like, picture, scrollTo, seen, tap, type, use, wait, words } from './phone.mjs';

const press = async (what) => {
  tap(await find(what));
  await wait(1300);
};
const cell = (name) => seen().filter((n) => n.kind.includes('EditText')).findIndex(like(name));

await use(async () => {
  go('/profile/themes');
  await press(/^Orchid$/);
  go('/exercise/edit');
  await find(/^Add muscles$/);
  await wait(1500);
  picture('form-empty');
  await type(cell(/^(Name|e\.g\.)/), 'Landmine press');
  await press(/^Add muscles$/);
  picture('muscles-list');
  await press(/^Chest$/);
  await press(/^Triceps$/);
  await press(/^Show the parts of Shoulders$/);
  await press(/^Front delt/);
  picture('muscles-ticked');
  await press(/^Done$/);
  picture('form-muscles');
  tap(await scrollTo(/^Chest, percent of the effort/, 0.2));
  await wait(1500);
  picture('percent-typing');
  for (const k of ['6', '0']) await press(new RegExp(`^${k}$`));
  picture('percent-typed');
  await press(/^Done$/);
  picture('form-percent');
  console.log(`form: ${words()}`);
  await press(/^You log: /);
  picture('log-list');
  await press(/^Done$/);
  tap(await scrollTo(/^Equipment: /, 0.2));
  await wait(1500);
  await press(/^Barbell$/);
  picture('equipment-list');
  await press(/^Done$/);
  picture('form-end');
  await press(/^Save$/);
  await wait(2500);
  picture('saved');

  // Every kind of note, and the unit of a column.
  go('/exercise/cat-bench');
  await wait(2500);
  tap(await scrollTo(/^Pinned note$/, 0.3));
  await wait(800);
  await type(cell(/Pinned note|^Seat height/), 'Seat 4, grip on the rings');
  picture('pinned-note');
  go('/workout/start');
  await press(/Upper and core$/);
  await press(/^Start workout$/);
  await find(/^End$/);
  await wait(2500);
  await press(/^Note$/);
  await type(cell(/^(Note|Seat height)/), 'Slow negatives');
  await press(/^Set 1\b.*Options$/);
  await type(cell(/^(Note|Felt easy)/), 'Felt easy');
  picture('set-note');
  await press(/^Done$/);
  picture('notes-on-the-card');
});
