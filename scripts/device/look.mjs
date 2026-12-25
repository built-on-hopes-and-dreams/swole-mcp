/**
 * The screens whose look is being settled, on a connected emulator (.github/workflows/look.yml). Changing what
 * is listed here and pushing takes the pictures; `settings.mjs` and the other rounds check the finished thing.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { H, W, drag, find, go, picture, sh, tap, use, wait } from './phone.mjs';

await use(async () => {
  go('/profile/account');
  await find(/^Username is locked/);
  await wait(2000);
  picture('account');
  // The page under the glass: large text and a large display make it long enough to scroll.
  const density = sh('wm', 'density').match(/(\d+)/)[1];
  sh('wm', 'density', '600');
  sh('settings', 'put', 'system', 'font_scale', '1.5');
  await wait(4000);
  go('/profile/account');
  await find(/^Username is locked/);
  picture('account-large');
  drag(W * 0.03, H * 0.7, W * 0.03, H * 0.55, 700);
  await wait(1500);
  picture('account-large-scrolled');
  sh('wm', 'density', density);
  sh('settings', 'put', 'system', 'font_scale', '1.0');
  await wait(4000);
  // A sheet blurs the page and its glass together.
  go('/profile/account');
  tap(await find(/^About Sex$/));
  await wait(1500);
  picture('account-sheet');
});
