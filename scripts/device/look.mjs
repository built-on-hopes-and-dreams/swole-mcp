/**
 * The screens whose look is being settled, on a connected emulator (.github/workflows/look.yml). Changing what
 * is listed here and pushing takes the pictures; `settings.mjs` and the other rounds check the finished thing.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { execFileSync } from 'node:child_process';
import { H, W, drag, find, go, picture, seen, sh, tap, use, wait } from './phone.mjs';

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


/** One step that fails costs its own pictures, not the rest. */
const step = async (what, run) => {
  try {
    await run();
  } catch (e) {
    console.log(`FAULT in ${what}: ${e.message}`);
    process.exitCode = 1;
  }
};
const down = (by) => drag(W * 0.015, H * 0.85, W * 0.015, H * (0.85 - by), 800);
const up = () => drag(W * 0.015, H * 0.35, W * 0.015, H * 0.9, 300);
const back = () => sh('input', 'keyevent', '4');
const workout = async () => {
  go('/workout/active');
  await find(/^End$/);
  await wait(1500);
};
const slideToEnd = async () => {
  const slide = await find(/^Slide to finish$/);
  drag(slide.x0 + 30, slide.y, slide.x1 - 10, slide.y, 1200);
  await wait(2500);
};

const round = async (theme) => {
  await step('the theme', async () => {
    go('/profile/themes');
    tap(await find(new RegExp(`^${theme}$`)));
    await wait(1500);
  });
  const shot = (name) => picture(`${name}-${theme.toLowerCase()}`);
  await step('the workout', async () => {
    await workout();
    up();
    up();
    await wait(1500);
    shot('workout-top');
    down(0.32);
    await wait(1500);
    shot('workout-sets');
  });
  await step('entering a set', async () => {
    const cells = seen().filter((n) => n.kind.includes('EditText') && n.y > H * 0.2 && n.y < H * 0.85);
    tap(cells.at(-2) ?? cells[0]);
    await wait(2500);
    shot('entering-a-set');
    back();
    await wait(1200);
  });
  await step('the set and its type', async () => {
    tap(await find(/^Set 3.*Options$/));
    await find(/^Type: /);
    await wait(1200);
    shot('set-options');
    tap(await find(/^Type: /));
    await wait(2500);
    shot('set-type-dropdown');
    back();
    await wait(900);
    back();
    await wait(1200);
  });
  await step('rest after every set', async () => {
    tap(await find(/^Rest .*after every set$/));
    await wait(2500);
    shot('rest-wheel');
    back();
    await wait(1200);
  });
  await step('the rest timer', async () => {
    tap(await find(/^Open timer/));
    await wait(2500);
    shot('rest-timer');
    back();
    await wait(1200);
  });
  await step('ending it', async () => {
    tap(await find(/^End$/));
    await find(/^Slide to finish$/);
    await wait(1200);
    shot('end-sheet');
    tap(await find(/^Keep going$/));
    await wait(1200);
  });
  await step('a timer', async () => {
    await show(`timer-fields-${theme.toLowerCase()}`, '/workout/timer-edit', /^Mode$/);
    tap(await find(/^Goal: /));
    await wait(2500);
    shot('timer-wheel');
    back();
    await wait(1000);
    tap(await find(/^Mode: /));
    await wait(2500);
    shot('timer-dropdown');
    back();
    await wait(1000);
  });
  await step('an exercise', async () => {
    await show(`exercise-${theme.toLowerCase()}`, '/exercise/cat-bench', /^About$/i);
  });
  await step('a post', async () => {
    go('/network');
    await find(/^Heavy lower$/);
    tap(await find(/^View post$/));
    await wait(4000);
    shot('post-opened');
  });
};
/** Ending a workout with no name. */
const nameless = async (theme) => {
  await step('no name', async () => {
    await workout();
    up();
    up();
    tap(await find(/^End$/));
    await slideToEnd();
    picture(`end-sheet-no-name-${theme.toLowerCase()}`);
    tap(await find(/^Keep going$/));
    await wait(1200);
  });
};

execFileSync('node', ['--conditions=@swole/source', '--import', 'tsx', 'scripts/device/friends.mjs'], { stdio: 'inherit' });
await use(async () => {
  go('/workout/start');
  tap(await find(/Upper and core$/));
  tap(await find(/^Start workout$/));
  await find(/^End$/);
  await wait(2500);
  tap(await find(/^Set 1 done$/));
  await wait(1500);
  tap(await find(/^Set 2 done$/));
  await wait(1500);
  await round('Volt');
  await round('Slate');
  await workout();
  up();
  up();
  await wait(1000);
  const title = await find(/./, { kind: 'EditText' });
  tap(title);
  await wait(1200);
  sh('input', 'keyevent', '123', ...Array(24).fill('67'));
  sh('input', 'keyevent', '66');
  await wait(1000);
  await nameless('Slate');
  go('/profile/themes');
  tap(await find(/^Volt$/));
  await wait(1500);
  await nameless('Volt');
});
