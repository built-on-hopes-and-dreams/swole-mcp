/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { find, go, like, picture, seen, sh, tap, type, use, wait, words } from './phone.mjs';

const press = async (what) => {
  tap(await find(what));
  await wait(1300);
};
const cell = (name) => seen().filter((n) => n.kind.includes('EditText')).findLastIndex(like(name));

await use(async () => {
  go('/profile/themes');
  await press(/^Orchid$/);
  go('/workout/start');
  await press(/Upper and core$/);
  await press(/^Start workout$/);
  await find(/^End$/);
  await wait(2500);
  await press(/^Set 1\b.*Options$/);
  await type(cell(/^(Note|Felt easy)/), 'Felt easy, pin 6, spotter on the last two reps, elbows in and a slow way down every time');
  picture('sheet-to-do');
  await press(/^Done$/);
  await wait(1200);
  tap(await find(/^Set 1 done$/));
  await wait(2500);
  picture('plain-note');
  await press(/^Set 1\b.*Options$/);
  const top = () => seen().find(like(/^Performance$/)).y0;
  const tops = [top()];
  picture('sheet-performance');
  await press(/^Set settings$/);
  tops.push(top());
  picture('sheet-settings');
  await press(/^Type: /);
  await find(/^Warm-up$/);
  await wait(1500);
  picture('type-list');
  await press(/^Warm-up$/);
  tops.push(top());
  picture('sheet-warm-up');
  await press(/^Rest after: /);
  await wait(3000);
  picture('rest-wheels');
  sh('input', 'keyevent', '4');
  await wait(1200);
  await press(/^Performance$/);
  tops.push(top());
  picture('warm-up-performance');
  console.log(`tops: ${tops.join(' ')}`);
  if (new Set(tops).size > 1) throw new Error(`the sheet changed height: ${tops}`);
});
