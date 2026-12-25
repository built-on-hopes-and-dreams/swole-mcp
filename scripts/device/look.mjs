/**
 * The screens whose look is being settled, on a connected emulator (.github/workflows/look.yml). Changing what
 * is listed here and pushing takes the pictures; `settings.mjs` and the other rounds check the finished thing.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { H, W, drag, find, go, picture, sh, tap, use, wait } from './phone.mjs';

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
/** The page a little further down, so something is under the glass. */
const down = async (name, by) => {
  drag(W * 0.03, H * 0.75, W * 0.03, H * (0.75 - by), 700);
  await wait(1500);
  picture(name);
};


await use(async () => {
  await show('library', '/library', /^Exercises$/);
  await wait(4000); // the photos
  picture('library-photos');
  await show('progress', '/progress', /^Training$/);
  await show('themes', '/profile/themes', /^Themes$/);
  tap(await find(/^Slate$/));
  await wait(1500);
  picture('themes-slate');
  await show('slate-dashboard', '/', /^Start workout$/);
  await down('slate-dashboard-lower', 0.5);
  await down('slate-dashboard-body', 0.5);
  await wait(5000); // the body
  picture('slate-body');
  await show('slate-library', '/library', /^Exercises$/);
  await wait(3000);
  picture('slate-library-photos');
  await show('slate-lifestyle', '/lifestyle', /^Food$/);
  await show('slate-network', '/network', /^Find people$/);
  await show('slate-progress', '/progress', /^Training$/);
  await show('slate-timer', '/workout/timer-edit', /^Mode$/);
  tap(await find(/^Mode: /));
  await wait(6000);
  picture('slate-dropdown');
  tap(await find(/^Timer$/));
  await wait(900);
  tap(await find(/^Goal: /));
  await wait(2500);
  picture('slate-wheels');
  sh('input', 'keyevent', '4');
  await wait(900);
  tap(await find(/^Name$/, { kind: 'EditText' }));
  await wait(2500);
  picture('slate-input');
  await show('slate-account', '/profile/account', /^Account$/);
  await show('slate-profile', '/profile', /^Profile$/);
  await show('slate-food-day', '/diet/day', /^Food, /);
  await show('slate-sleep', '/sleep/day', /^Sleep, /);
  await show('slate-body-weight', '/body', /^Weight$/);
  await show('slate-exercise', '/exercise/cat-bench', /^About$/);
  await show('slate-progression', '/exercise/progression?id=cat-bench', /^Next session$/);
  await show('slate-privacy', '/social/privacy', /^Privacy$/);
  await show('slate-qr', '/social/qr', /^Add in person$/);
});
