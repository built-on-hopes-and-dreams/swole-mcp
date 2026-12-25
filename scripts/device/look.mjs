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

/** One theme across the app; `set` is ticked for its rest timer. */
const round = async (theme, set, all = true) => {
  const id = theme.toLowerCase();
  const shot = (name) => picture(`${id}-${name}`);
  await step('the theme', async () => {
    go('/profile/themes');
    tap(await find(new RegExp(`^${theme}$`)));
    await wait(1500);
    shot('themes');
  });
  if (all) await step('the main screens', async () => {
    await show(`${id}-dashboard`, '/', /^(Start workout|In progress)$/);
    await show(`${id}-library`, '/library', /^Exercises$/);
    await show(`${id}-lifestyle`, '/lifestyle', /^Food$/);
    await show(`${id}-network`, '/network', /^Heavy lower$/);
    await show(`${id}-progress`, '/progress', /^Training$/);
    down(0.6);
    await wait(1500);
    shot('progress-calendar');
  });
  await step('the rest timer', async () => {
    await workout();
    up();
    await wait(1200);
    if (set) {
      tap(await find(new RegExp(`^Set ${set} done$`)));
    } else {
      tap(await find(/^Start a timer$/));
      tap(await find(/^Start$/));
    }
    await wait(2500);
    tap(await find(/^Open timer/));
    await wait(2500);
    shot('rest-timer');
    const stop = seen().find((n) => n.says === 'Stop timer' || n.text === 'Stop timer');
    if (stop) tap(stop);
    await wait(2500);
  });
  if (all) await step('the workout', async () => {
    await workout();
    up();
    await wait(1200);
    shot('workout');
    tap(await find(/^Superset: A .* sets done$/));
    await wait(1500);
    down(0.5);
    await wait(1500);
    shot('superset');
  });
  if (all) await step('entering a set', async () => {
    await workout();
    up();
    await wait(1200);
    tap(await find(/^Set 3 · Weight/));
    await wait(2500);
    shot('keypad');
    back();
    await wait(1200);
  });
  await step('the set and its type', async () => {
    await workout();
    up();
    await wait(1200);
    tap(await find(/^Set 3.*Options$/));
    await find(/^Type: /);
    await wait(1200);
    shot('set-sheet');
    tap(await find(/^Type: /));
    await wait(2500);
    shot('dropdown');
    back();
    await wait(900);
    back();
    await wait(1200);
  });
  if (all) await step('a muscle body', async () => {
    await show(`${id}-exercise`, '/exercise/cat-bench', /^About$/i);
    const box = await find(/^Muscles it works$/);
    drag(W * 0.8, box.y + 90, W * 0.2, box.y + 90, 400);
    await wait(4000);
    shot('muscle-body');
  });
  await step('a time wheel', async () => {
    await workout();
    up();
    await wait(1200);
    tap(await find(/^Rest .* after every set$/));
    await wait(2500);
    shot('time-wheel');
    back();
    await wait(1200);
  });
  // The workout has no name now: the sheet says so.
  if (all) await step('a missing name', async () => {
    await workout();
    up();
    up();
    tap(await find(/^End$/));
    await slideToEnd();
    if (!seen().some((n) => n.focused && n.kind.includes('EditText'))) await slideToEnd();
    shot('missing-name');
    sh('input', 'keyevent', '4');
    await wait(1000);
    const keep = seen().find((n) => n.text === 'Keep going');
    if (keep) tap(keep);
    await wait(1200);
  });
};

execFileSync('node', ['--conditions=@swole/source', '--import', 'tsx', 'scripts/device/friends.mjs'], { stdio: 'inherit' });
await use(async () => {
  await step('water past its target', async () => {
    go('/lifestyle');
    for (let i = 0; i < 3; i++) {
      tap(await find(/^Log a bottle/));
      await wait(1200);
    }
  });
  go('/workout/start');
  tap(await find(/Upper and core$/));
  tap(await find(/^Start workout$/));
  await find(/^End$/);
  await wait(2500);
  await step('no name', async () => {
    tap(await find(/./, { kind: 'EditText' }));
    await wait(1200);
    sh('input', 'keyevent', '123', ...Array(24).fill('67'));
    sh('input', 'keyevent', '66');
    await wait(1000);
  });
  await round('Orchid', 1);
  await round('Ronin', 2);
  await round('Volt', 3, false);
  await round('Slate', null, false);
});
