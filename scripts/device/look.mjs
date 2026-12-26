/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { APP, find, go, like, logged, open, picture, restarted, seen, sh, tap, use, wait } from './phone.mjs';

const press = async (what) => {
  tap(await find(what));
  await wait(1300);
};
const pid = () => {
  try {
    return sh('pidof', APP).trim();
  } catch {
    return 'none';
  }
};
// How often the app has asked for an update since the log began, and what it was told.
const asked = () => logged(/dev\.expo\.updates.*state change: Check[, ]/).length;
const told = () => [...new Set(logged(/dev\.expo\.updates.*state change/).map((l) => `${l.match(/state change: (\w+)/)?.[1]}${l.match(/checkError=\{message=[^}]{0,200}/)?.[0] ?? ''}`))].join(' | ');
const swipeAway = () => {
  const id = sh('am', 'stack', 'list').split('\n').find((l) => l.includes(`${APP}/`))?.match(/taskId=(\d+)/)?.[1];
  sh('input', 'keyevent', '3');
  if (id) sh('am', 'stack', 'remove', id);
  return id;
};
const again = async (how, leave) => {
  const before = { pid: pid(), asked: asked() };
  const did = leave();
  await wait(6000);
  const between = pid();
  restarted();
  open();
  await find(/^(Start workout|Resume workout|End|In progress)/i, { ms: 90_000 });
  await wait(9000);
  console.log(`${how} (${did ?? ''}): process ${before.pid} -> ${between} -> ${pid()}; asked for an update ${before.asked} -> ${asked()}`);
};
const home = () => void sh('input', 'keyevent', '3');

await use(async () => {
  await wait(5000);
  console.log(`opened fresh: process ${pid()}, asked ${asked()} times; ${told()}`);
  await again('no workout, Home', home);
  await again('no workout, swiped away', swipeAway);
  go('/workout/start');
  await press(/Upper and core$/);
  await press(/^Start workout$/);
  await find(/^End$/);
  await wait(3000);
  await again('workout running, Home', home);
  await again('workout running, swiped away', swipeAway);
  await again('workout running, swiped away again', swipeAway);
  picture('workout-still-running');
  // Stopped from the phone's own settings.
  await again('workout running, Force stop', () => void sh('am', 'force-stop', APP));
  picture('after-a-force-stop');
  console.log(`still there: ${seen().filter(like(/Upper and core|In progress|Resume/)).map((n) => n.text || n.says).join(' | ')}`);
  console.log(`told: ${told()}`);
});
