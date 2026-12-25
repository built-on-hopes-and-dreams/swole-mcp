/**
 * The screens whose look is being settled, on a connected emulator (.github/workflows/look.yml). Changing what
 * is listed here and pushing takes the pictures; `settings.mjs` and the other rounds check the finished thing.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { execFileSync } from 'node:child_process';
import { APP, find, go, logged, picture, sh, since, tap, use, wait } from './phone.mjs';

const read = (flags) => {
  const at = Date.now();
  let got;
  try {
    const xml = execFileSync('adb', ['shell', 'CLASSPATH=/system/framework/uiautomator.jar:/data/local/tmp/look.jar', 'app_process', '/', 'Look', String(flags)], { encoding: 'utf8', timeout: 200_000, maxBuffer: 1 << 28 });
    got = `${xml.match(/<done.*/)?.[0]} timer button: ${/Stop/.test(xml)}`;
  } catch (e) {
    got = String(e.stderr || e.message).trim().slice(0, 160);
  }
  console.log(`${since()} s: MEASURE flags ${flags}: ${got} (${Date.now() - at} ms)`);
};
const frames = async (name) => {
  sh('dumpsys', 'gfxinfo', APP, 'reset');
  await wait(8000);
  const g = sh('dumpsys', 'gfxinfo', APP);
  console.log(`${since()} s: MEASURE frames, ${name}: ${['Total frames rendered', 'Janky frames', '50th percentile', '90th percentile', '50th gpu percentile'].map((k) => g.match(new RegExp(`${k}: .*`))?.[0]).join(' | ')}`);
};
const measure = async (name) => {
  picture(name);
  await frames(name);
  for (const flags of [8, 8, 40, 42, 8]) read(flags);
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
  console.log(logged(/am_kill|Killing|lowmemorykiller|Accessib|UiAutomation|SIGKILL/).slice(-60).map((l) => `MEASURE ${l.slice(0, 220)}`).join('\n'));
});
