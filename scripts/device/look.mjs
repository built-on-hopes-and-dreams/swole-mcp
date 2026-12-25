/**
 * The screens whose look is being settled, on a connected emulator (.github/workflows/look.yml). Changing what
 * is listed here and pushing takes the pictures; `settings.mjs` and the other rounds check the finished thing.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { find, go, picture, sh, tap, use, wait } from './phone.mjs';

const show = async (name, path, what) => {
  go(path);
  // One screen that isn't there costs its own picture, not the rest.
  await find(what).catch((e) => {
    console.log(e.message);
    process.exitCode = 1;
  });
  await wait(1500);
  picture(name);
};


await use(async () => {
  await show('lifestyle-partly', '/lifestyle', /^Food$/);
  for (let i = 0; i < 3; i++) {
    tap(await find(/^Log a bottle/));
    await wait(1200);
  }
  await wait(6000);
  picture('lifestyle-over');
  await show('food', '/diet/day', /^Targets$/);
  tap(await find(/^Day before$/));
  await wait(2000);
  picture('food-yesterday');
  tap(await find(/^Today$/));
  await show('sleep', '/sleep/day', /^Total sleep$/);
  await show('themes-volt', '/profile/themes', /^Themes$/);
  tap(await find(/^Slate$/));
  await wait(2000);
  picture('themes-slate');
  await show('slate-dashboard', '/', /^Start workout$/);
  await show('slate-library', '/library', /^Exercises$/);
  await wait(3000);
  picture('slate-library-photos');
  await show('slate-lifestyle', '/lifestyle', /^Food$/);
  await show('slate-timer', '/workout/timer-edit', /^Mode$/);
  tap(await find(/^Mode: /));
  await wait(6000);
  picture('slate-dropdown');
  sh('input', 'keyevent', '4');
  await wait(900);
  await show('slate-account', '/profile/account', /^Account$/);
  await show('slate-network', '/network', /^Find people$/);
  await show('slate-progress', '/progress', /^Training$/);
  // A new Activity (Back closed the old one) keeps the theme and its bars.
  for (let i = 0; i < 4; i++) sh('input', 'keyevent', '4');
  await wait(2500);
  await show('slate-opened-again', '/', /^Start workout$/);
  sh('cmd', 'overlay', 'enable', 'com.android.internal.systemui.navbar.threebutton');
  await wait(4000);
  await show('slate-three-buttons', '/library', /^Exercises$/);
  await show('back-to-volt', '/profile/themes', /^Themes$/);
  tap(await find(/^Volt$/));
  await wait(2000);
  picture('volt-three-buttons');
});
