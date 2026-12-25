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


/** What the phone says of the bars' icons: which windows asked for dark ones. */
const bars = (when) => console.log(when, (sh('dumpsys', 'window').match(/^.*(apr=|mLastAppearance|mFocusedApp|LIGHT_STATUS|LIGHT_NAV).*$/gm) ?? []).map((l) => l.trim()).slice(0, 14).join(' || '));

await use(async () => {
  await show('lifestyle-today', '/lifestyle', /^Food$/);
  tap(await find(/^Day before$/));
  await wait(2000);
  picture('lifestyle-yesterday');
  tap(await find(/^Today$/));
  await wait(1500);
  for (let i = 0; i < 3; i++) {
    tap(await find(/^Log a bottle/));
    await wait(1200);
  }
  await wait(6000);
  picture('water-over');
  tap(await find(/^Take back the last water$/));
  await wait(6000);
  picture('water-back');
  await show('food-today', '/diet/day', /^Food, /);
  tap(await find(/^Day before$/));
  await wait(2000);
  picture('food-yesterday');
  tap(await find(/^Today$/));
  bars('volt');
  await show('themes', '/profile/themes', /^Themes$/);
  tap(await find(/^Slate$/));
  await wait(1500);
  picture('themes-slate');
  bars('slate');
  await wait(3000);
  bars('slate, 3 s later');
  sh('input', 'keyevent', '3');
  await wait(2000);
  go('/lifestyle');
  await wait(3000);
  picture('slate-lifestyle');
  bars('slate, after the launcher');
  await show('slate-dashboard', '/', /^Start workout$/);
  await show('slate-account', '/profile/account', /^Account$/);
  await show('slate-food-day', '/diet/day', /^Food, /);
  await show('slate-timer', '/workout/timer-edit', /^Mode$/);
  tap(await find(/^Mode: /));
  await wait(6000);
  picture('slate-dropdown');
  sh('input', 'keyevent', '4');
  await wait(900);
  tap(await find(/^Lead-in time: /));
  await wait(2500);
  picture('slate-wheels');
  sh('input', 'keyevent', '4');
  await wait(900);
  sh('cmd', 'overlay', 'enable', 'com.android.internal.systemui.navbar.threebutton');
  await wait(4000);
  await show('slate-three-buttons', '/library', /^Exercises$/);
  await show('slate-three-buttons-qr', '/social/qr', /^Add in person$/);
});
