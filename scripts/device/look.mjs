/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { find, go, tap, use, wait } from './phone.mjs';
import { setSheet } from './set-sheet.mjs';

const press = async (what) => {
  tap(await find(what));
  await wait(1300);
};

// Where the caret goes when a note's tab is left: without the fix.
await use(async () => {
  go('/workout/start');
  await press(/Upper and core$/);
  await press(/^Start workout$/);
  await find(/^End$/);
  await wait(2500);
  await setSheet();
});
