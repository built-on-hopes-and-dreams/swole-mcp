/**
 * The screens whose look is being settled, on a connected emulator (.github/workflows/look.yml). Changing what
 * is listed here and pushing takes the pictures; `settings.mjs` and the other rounds check the finished thing.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { APP, find, go, picture, sh, since, tap, use, wait } from './phone.mjs';

const frames = async (name) => {
  sh('dumpsys', 'gfxinfo', APP, 'reset');
  await wait(8000);
  const g = sh('dumpsys', 'gfxinfo', APP);
  console.log(`${since()} s: MEASURE frames, ${name}: ${['Total frames rendered', 'Janky frames', '50th percentile', '90th percentile', '50th gpu percentile'].map((k) => g.match(new RegExp(`${k}: .*`))?.[0]).join(' | ')}`);
};
const measure = async (name) => {
  picture(name);
  await frames(name);
  await frames(name);
};

await use(async () => {
  go('/workout/start');
  tap(await find(/Upper and core$/));
  tap(await find(/^Start workout$/));
  await find(/^End$/);
  await wait(2500);
  await measure('still');
  tap(await find(/^Start a timer$/));
  await wait(2000);
  tap(await find(/^Stopwatch$/));
  await wait(1000);
  tap(await find(/^Start$/));
  await wait(3000);
  await measure('ring');
  tap(await find(/^Open timer/));
  await wait(3000);
  await measure('ring-in-a-sheet');
});
// before
