/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { find, go, tap, use, wait } from './phone.mjs';
import { setSheet } from './set-sheet.mjs';

await use(async () => {
  go('/profile/themes');
  tap(await find(/^Orchid$/));
  await wait(1200);
  go('/workout/start');
  tap(await find(/Upper and core$/));
  tap(await find(/^Start workout$/));
  await find(/^End$/);
  await wait(2500);
  await setSheet();
});
