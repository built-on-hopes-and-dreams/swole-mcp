/**
 * The settings, on a connected emulator (.github/workflows/device.yml): the profile's tiles, the account with
 * its locked values, units, body measurements and the screens that share their parts, on this phone, then on a
 * narrow one with large text, then a new account's onboarding. Every part is looked at before a fault ends the run.
 *   node scripts/device/settings.mjs <folder for the pictures>
 */
import { execFileSync, spawn } from 'node:child_process';
import { alive, density, densityFor, drag, find, go, H, like, picture, scrollTo, seen, sh, sized, tap, type, use, W, wait, words } from './phone.mjs';
import { routineWeek } from './routine-week.mjs';

const faults = [];
async function part(name, run) {
  try {
    await run();
    alive(name);
  } catch (e) {
    if (/the app (ended|froze)/.test(e.message)) throw e;
    faults.push(`${name}: ${e.message}`);
    console.log(`FAULT in ${name}: ${e.message}`);
    // A sheet it left open lies over every page after it.
    if (seen().some(like(/^Workout on$/i))) back();
  }
}
const back = () => sh('input', 'keyevent', '4');
const show = async (name, path, what, ms = 30_000) => {
  go(path);
  const n = await find(what, { ms });
  await wait(1200);
  picture(name);
  return n;
};
const down = async (name, by = 0.5) => {
  drag(W * 0.03, H * 0.8, W * 0.03, H * (0.8 - by), 700);
  await wait(900);
  picture(name);
};
/** Holds something and takes the picture while the finger is still on it. */
const hold = async (n, name) => {
  const [x, y] = [String(Math.round(n.x)), String(Math.round(n.y))];
  const finger = spawn('adb', ['shell', 'input', 'swipe', x, y, x, y, '6000']);
  await wait(2500);
  picture(name);
  await new Promise((r) => finger.on('exit', r));
};
const must = (what, why) => {
  if (!seen().some(like(what))) faults.push(`${why}. On the screen: ${words()}`);
};
const mustNot = (what, why) => {
  if (seen().some(like(what))) faults.push(why);
};

const profile = async (tag) => {
  await show(`${tag}profile`, '/profile', /^Account$/);
  await show(`${tag}account`, '/profile/account', /^Username/);
  if (seen().filter((n) => n.kind.includes('EditText')).some((n) => /checklifter|lifter@/.test(n.text))) faults.push('a locked value is still an input');
};
const units = async (tag) => {
  await show(`${tag}units-metric`, '/profile/units', /^Imperial$/);
  tap(await find(/^Imperial$/));
  await wait(800);
  picture(`${tag}units-imperial`);
  tap(await find(/^Custom$/));
  await wait(800);
  picture(`${tag}units-custom`);
};

await use(async () => {
  await part('without the health-data consent, weight and height are in reach', async () => {
    go('/lifestyle');
    const own = await scrollTo(/^Weight and height$/, 0.6);
    picture('lifestyle-before-consent');
    tap(own);
    await find(/^Weight \(/);
    await wait(1200);
    picture('measure-before-consent');
    mustNot(/^Neck/, 'a tape site is asked for before the consent');
    go('/lifestyle');
    tap(await scrollTo(/^Your rights$/, 0.6));
    await find(/Data Protection Board of India/);
    await wait(1200);
    picture('consent-rights');
    mustNot(/not set yet|not published yet/i, 'the notice speaks of what this build lacks');
    back();
    await wait(800);
    tap(await scrollTo(/^Agree and start$/i, 0.6));
    await find(/Log food/i);
  });

  await part('profile', () => profile(''));
  await part('the locks', async () => {
    await hold(await find(/^Username is locked/), 'account-username-held');
    must(/^Username is locked/, 'the lock is gone after it was held');
    await hold(await find(/^Email is locked/), 'account-email-held');
    await down('account-below', 0.4);
  });
  await part('units', async () => {
    await units('');
    tap(await find(/^Body measurements: /));
    await wait(1500);
    picture('units-picker');
    tap(await find(/^Inches/));
    await wait(1200);
    picture('units-custom-inches');
    tap(await find(/^Save$/i));
    await wait(1500);
  });

  await part('body measurements', async () => {
    await show('sites', '/body/sites', /^Days between rounds$/);
    for (const site of [/^Neck$/, /^Waist at navel$/]) {
      const name = await scrollTo(site, 0.3);
      const track = seen().filter(like(/^Track$/)).sort((a, b) => Math.abs(a.y - name.y) - Math.abs(b.y - name.y))[0];
      tap(track);
      await wait(700);
    }
    picture('sites-tracked');
    await down('sites-2', 0.6);
    await show('measure', '/body/measure', /^Height \(ft in\)/);
    const box = seen().filter((n) => n.kind.includes('EditText'));
    if (box[1]) {
      tap(box[1]);
      await wait(2500);
      picture('measure-height-keypad');
      back();
      await wait(800);
    }
    await show('body', '/body', /^Weight$/i);
    const height = await scrollTo(/^Height, /, 0.45);
    picture('body-measurements');
    // Any reading opens to be corrected or deleted.
    tap(height);
    await find(/^Height \(/);
    await wait(1200);
    picture('height-reading');
    back();
  });

  await part('the other screens that share these parts', async () => {
    await show('lifestyle-settings', '/profile/lifestyle', /^Hide numbers/);
    await show('sleep-target', '/sleep/target', /^Work days$/);
    back();
    await wait(1500);
    await show('step-target', '/diet/step-target', /^Steps a day/);
    back();
    await wait(1500);
    await show('water-sizes', '/diet/cups', /^Glass \((ml|fl oz)\)/);
    back();
    await wait(1500);
    await show('targets', '/diet/targets', /^Your diet/);
    await show('training-settings', '/profile/training', /^Warm-up$/);
    await hold(await find(/^Working is locked/), 'training-held');
    await show('lifts', '/progress/lifts', /^Lifts to follow$/i);
    await show('health', '/profile/health', /Health Connect/i);
    await show('assistant', '/profile/assistant', /^On-device assistant$/i);
    await show('your-data', '/profile/data', /Export my data/i);
    await show('privacy', '/social/privacy', /^Private$/);
    // Turned on and off again by its row, and it says which it is.
    const search = /^Show me in search/;
    const atItsSwitch = async () => tap({ ...(await find(search)), x: W * 0.86 });
    await atItsSwitch();
    await wait(1500);
    picture('privacy-switched');
    await atItsSwitch();
    await wait(1500);
    await down('privacy-2');
    await down('privacy-3');
    await down('privacy-4');
    await show('agents', '/profile/agents', /^Connected agents$/i);
    await show('meal-slots', '/diet/meal-slots', /^Breakfast$/i);
    await show('timers-list', '/workout/timers', /^Carry,/);
    await show('templates-list', '/library/templates', /^New template$/i);
    await show('start-list', '/workout/start', /^Empty workout$/);
    await show('exercise-progression-row', '/exercise/cat-bench', /BENCH PRESS/i);
    await show('timer-edit-about', '/workout/timer-edit', /^Mode$/);
    await show('new-exercise', '/exercise/edit', /^Add muscles$/i);
  });

  await part('inputs', async () => {
    // Being edited: the outline alone says which one.
    go('/profile/account');
    await find(/^Username is locked/);
    await wait(1200);
    tap(seen().find((n) => n.kind.includes('EditText')));
    await wait(1800);
    picture('input-focused');
    back();
    await wait(800);
    await show('weigh-in', '/body/weigh', /^Weight \(/);
    await show('body-fat', '/body/fat', /^Body fat \(%\)$/);
    await show('sleep-log', '/sleep/log', /^Woke up$/);
    await show('food-new', '/diet/food', /^Values$/i);
    await down('food-new-2');
    go('/diet/targets');
    tap(await find(/^Recalculate$/i));
    await scrollTo(/^Protein \(g per kg/, 0.3);
    await wait(1200);
    picture('targets');
    await down('targets-2');
    await show('routine-new', '/routine/edit', /^Name$/i);
  });

  await part("a routine's week, with a hundred templates", async () => {
    execFileSync('node', ['--conditions=@swole/source', '--import', 'tsx', 'scripts/device/hundred.mjs'], { stdio: 'inherit' });
    go('/library/templates');
    await find(/^\d{3} templates$/, { ms: 120_000 });
    faults.push(...(await routineWeek('week')));
  });

  // A small phone read by someone who needs large text: nothing may be cut off or run out of the screen.
  await part('narrow, with large text', async () => {
    const usual = density();
    await sized(densityFor(320), '1.3');
    try {
      await profile('narrow-');
      await down('narrow-account-2', 0.4);
      await units('narrow-');
      await down('narrow-units-2', 0.4);
      await show('narrow-measure', '/body/measure', /^Weight \(/);
      await show('narrow-lifestyle-settings', '/profile/lifestyle', /^Hide numbers/);
      await show('narrow-timer', '/workout/timer-edit', /^Mode$/);
      tap(await scrollTo(/^Add checkpoint$/, 0.4));
      await wait(1200);
      await scrollTo(/^Add checkpoint$/, 0.3);
      picture('narrow-timer-checkpoint');
      await show('narrow-meal-slots', '/diet/meal-slots', /^Breakfast$/i);
      await show('narrow-privacy', '/social/privacy', /^Private$/);
      faults.push(...(await routineWeek('narrow-week')));
    } finally {
      await sized(densityFor(320), '1.0');
      await part('narrow, at the usual text size', async () => {
        await profile('small-');
        await units('small-');
      });
      await sized(usual, '1.0');
    }
  });

  await part('a new account', async () => {
    go('/profile');
    tap(await scrollTo(/^Sign out$/, 0.4));
    await find(/^Sign out\?$/i);
    await wait(800);
    tap(seen().filter(like(/^Sign out$/i)).at(-1));
    tap(await find(/^Create account$/i));
    await wait(800);
    await type(0, 'newcomer@swole.test');
    await type(1, 'New-check-1');
    tap(await find(/^Create account$/i, { kind: 'Button' }));
    await find(/^Username$/, { ms: 90_000 });
    await wait(1500);
    picture('onboarding-1');
    await type(0, 'Newcomer');
    await type(1, 'newcomer');
    await wait(3000);
    picture('onboarding-1-filled');
    tap(await find(/^Next$/i));
    await find(/^Imperial$/, { ms: 60_000 });
    await wait(1500);
    picture('onboarding-2');
    tap(await find(/^Next$/i));
    await find(/^Height$/);
    await wait(1500);
    picture('onboarding-3');
    // Wrong or missing: each says so in words, in its outline too.
    tap(await find(/^Start lifting$/i));
    await wait(1500);
    picture('onboarding-3-errors');
    for (const [i, text] of ['178', '78'].entries()) await type(i, text);
    tap(await find(/^Date of birth: /));
    await find(/^Date of birth Day$/);
    // The sheet's three come after the page's own.
    const before = seen().filter((n) => n.kind.includes('EditText')).length - 3;
    for (const [i, text] of ['12', '04', '1998'].entries()) await type(before + i, text);
    picture('onboarding-3-birth');
    tap(await find(/^Done$/));
    await wait(1200);
    tap(await scrollTo(/^Sex: /, 0.3));
    await wait(1200);
    tap(await find(/^Male$/));
    await wait(1200);
    picture('onboarding-3-filled');
    tap(await find(/^Start lifting$/i));
    await find(/^Start workout$/i, { ms: 120_000 });
    await show('newcomer-measure', '/body/measure', /^Height \(/);
    must(/^Last: 178 cm/, 'the height typed while starting is not among the measurements');
    await show('newcomer-routine', '/routine/edit', /^New template$/);
  });
  if (faults.length) throw new Error(faults.join('\n'));
});
