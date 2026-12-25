/**
 * The screens whose look is being settled, on a connected emulator (.github/workflows/look.yml). Changing what
 * is listed here and pushing takes the pictures; `settings.mjs` and the other rounds check the finished thing.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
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

const superset = /^Superset: A .* sets done$/;
/** The pictures of the running workout itself, at the text size the phone has now. */
const pages = async (shot) => {
  await step('the workout', async () => {
    await workout();
    up();
    await wait(1200);
    shot('workout-top');
    tap(await find(superset));
    await wait(1500);
    down(0.5);
    await wait(1500);
    shot('superset');
    for (let i = 0; i < 4; i++) down(0.6);
    await wait(1500);
    shot('workout-end');
  });
};
const round = async (theme, set) => {
  await step('the theme', async () => {
    go('/profile/themes');
    tap(await find(new RegExp(`^${theme}$`)));
    await wait(1500);
  });
  const shot = (name) => picture(`${name}-${theme.toLowerCase()}`);
  // While a rest runs nothing on the screen stands still for the reader, so its picture comes first.
  await step('the rest timer', async () => {
    await workout();
    up();
    await wait(1200);
    tap(await find(new RegExp(`^Set ${set} done$`)));
    await wait(1500);
    tap(await find(/^Open timer/));
    await wait(2500);
    shot('rest-timer');
    const stop = seen().find((n) => n.says === 'Stop timer' || n.text === 'Stop timer');
    if (stop) tap(stop);
    await wait(2500);
  });
  await pages(shot);
  await step('entering a set', async () => {
    await workout();
    up();
    await wait(1200);
    tap(await find(/^Set 3 · Weight/));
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
  await step('a timer', async () => {
    go('/workout/timer-edit');
    tap(await find(/^Mode: /));
    await wait(2500);
    shot('timer-dropdown');
    back();
    await wait(1000);
  });
  await step('an exercise', async () => {
    await show(`exercise-${theme.toLowerCase()}`, '/exercise/cat-bench', /^About$/i);
  });
  await step('large text', async () => {
    sh('settings', 'put', 'system', 'font_scale', '1.3');
    try {
      await wait(3000);
      await pages((name) => shot(`large-${name}`));
    } finally {
      sh('settings', 'put', 'system', 'font_scale', '1.0');
      await wait(3000);
    }
  });
};

await use(async () => {
  go('/workout/start');
  tap(await find(/Upper and core$/));
  tap(await find(/^Start workout$/));
  await find(/^End$/);
  await wait(2500);
  // A big volume: 1,234.5 kg for 10.
  await step('a heavy set', async () => {
    tap(await find(/^Set 1 · Weight/));
    await wait(1500);
    for (const k of [/^1$/, /^2$/, /^3$/, /^4$/, /^Decimal point$/, /^5$/, /^Done$/]) {
      tap(await find(k, { kind: 'Button' }));
      await wait(300);
    }
    await wait(1000);
  });
  await round('Volt', 1);
  await round('Slate', 2);
});
