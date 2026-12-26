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
const cell = (name) => seen().filter((n) => n.kind.includes('EditText')).findLastIndex(like(name));

await use(async () => {
  go('/profile/themes');
  await press(/^Orchid$/);
  go('/exercise/edit');
  await press(/^Add muscles$/);
  await press(/^Chest$/);
  await press(/^Triceps$/);
  await press(/^Show the parts of Shoulders$/);
  await press(/^Front delt/);
  await press(/^Done$/);
  tap(await scrollTo(/^Chest, percent of the effort/, 0.2));
  await wait(1500);
  const shown = () => ['Chest', 'Triceps', 'Front delt'].map((m) => seen().find((n) => n.kind.includes('EditText') && n.says.startsWith(`${m}, percent`))?.text);
  const expect = (want, when) => {
    const got = shown().join(' ');
    console.log(`${when}: ${got}`);
    if (got !== want) throw new Error(`${when}: ${got}, not ${want}. ${words()}`);
  };
  const keys = async (n) => {
    for (const k of n) await press(new RegExp(`^${k}$`));
  };
  // Several in a row on one pad, the last typed holding.
  await keys('60');
  await press(/^Next$/);
  await keys('30');
  await press(/^Done$/);
  await wait(1000);
  expect('60 30 10', 'typed two');
  picture('form-percent');
  // Too much for the others, then removed with the pad open: it stays gone.
  tap(await find(/^Triceps, percent of the effort/));
  await wait(1200);
  await keys('99');
  await press(/^Remove Triceps$/);
  await wait(1500);
  if (shown()[1] !== undefined) throw new Error('a removed muscle came back');
  picture('form-removed');

  // Every kind of note, and the unit of a column.
  go('/exercise/cat-bench');
  await wait(2500);
  tap(await scrollTo(/^Pinned note$/, 0.3));
  await wait(800);
  await type(cell(/Pinned note|^Seat height/), 'Seat 4, grip on the rings');
  await scrollTo(/^Timer$|^Rest$/, 0.35);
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
  await wait(1500);
  picture('notes-on-the-card');
  tap(await find(/^Set 1 done$/));
  await wait(2500);
  picture('notes-done');
});
