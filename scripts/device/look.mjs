/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { H, W, drag, find, go, like, picture, seen, sh, tap, type, use, wait } from './phone.mjs';

const back = () => sh('input', 'keyevent', '4');
const press = async (what) => {
  tap(await find(what));
  await wait(1300);
};
const dp = W / 411.4;
const touch = (what, x, y) => sh('input', 'motionevent', what, String(Math.round(x)), String(Math.round(y)));

await use(async () => {
  go('/profile/themes');
  await press(/^Orchid$/);
  go('/workout/start');
  await press(/Upper and core$/);
  await press(/^Start workout$/);
  await find(/^End$/);
  await wait(2500);
  // A note of two lines on the second set.
  await press(/^Set 2\b.*Options$/);
  await type(seen().filter((n) => n.kind.includes('EditText')).length - 1, 'Slow on the way down and a full stop at the chest, elbows in');
  await press(/^Done$/);
  await wait(1500);
  tap(await find(/^Set 1 done$/));
  await wait(3500);
  picture('sets');
  const at = seen().filter(like(/^Set [123]\b.*(Options|done)$/)).map((n) => `${n.says}: ${Math.round((n.y1 - n.y0) / dp)} high at ${Math.round(n.y / dp)}`);
  console.log(`rows: ${at.join(' | ')}`);
  // A touch in the gap over a well types in it.
  const well = seen().find(like(/^Set 3 · Reps/i)) ?? seen().filter((n) => n.kind.includes('EditText')).at(-1);
  sh('input', 'tap', String(Math.round(well.x)), String(Math.round(well.y0 - 4 * dp)));
  await wait(3000);
  picture('typing');
  const typing = seen().some(like(/^Next$/));
  console.log(`a touch over the well: ${typing ? 'types in it' : 'does nothing'}`);
  if (typing) {
    // From one cell to the next, in the gap again: the pad stays, for the new cell.
    const kg = seen().find(like(/^Set 3 · (Load|Weight)/i));
    if (kg) {
      sh('input', 'tap', String(Math.round(kg.x)), String(Math.round(kg.y0 - 4 * dp)));
      await wait(2500);
      picture('typing-beside');
      console.log(`from cell to cell in the gap: the pad ${seen().some(like(/^Next$/)) ? 'stays' : 'closes'}`);
    }
    back();
    await wait(2000);
  }
  // Held and pulled left.
  const row = await find(/^Set 3\b.*Options$/);
  touch('DOWN', W * 0.7, row.y);
  await wait(900);
  for (const x of [0.65, 0.6, 0.52, 0.48]) touch('MOVE', W * x, row.y);
  await wait(900);
  picture('swiped');
  touch('MOVE', W * 0.7, row.y);
  touch('UP', W * 0.7, row.y);
  await wait(2000);
  // A cancelled swipe asks nothing; a question left open would cover the page.
  const ask = seen().find(like(/^(Cancel|Keep|Not now)$/));
  if (ask) tap(ask);
  await wait(1500);
  await press(/^Superset: /);
  await wait(1500);
  drag(W * 0.5, H * 0.75, W * 0.5, H * 0.35, 500);
  await wait(2500);
  picture('superset');
  // The phone's text at its larger size.
  sh('settings', 'put', 'system', 'font_scale', '1.5');
  await wait(4000);
  go('/workout/active');
  await find(/^End$/, { ms: 60_000 });
  await wait(4000);
  picture('large-text');
  sh('settings', 'put', 'system', 'font_scale', '1.0');
});
