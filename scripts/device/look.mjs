/**
 * The screens whose look is being settled, on a connected emulator (.github/workflows/look.yml). Changing what
 * is listed here and pushing takes the pictures; `settings.mjs` and the other rounds check the finished thing.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { find, go, picture, use, wait } from './phone.mjs';

await use(async () => {
  go('/profile/account');
  await find(/^Username is locked/);
  await wait(2000);
  picture('account');
});
