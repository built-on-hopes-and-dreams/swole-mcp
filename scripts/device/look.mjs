/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { H, W, drag, find, go, like, picture, seen, sh, tap, type, use, wait } from './phone.mjs';

const press = async (what) => {
  tap(await find(what));
  await wait(1300);
};
const dp = W / 411.4;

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
  // Held, then pulled left, slowly enough for a picture on the way.
  const row = await find(/^Set 3\b.*Options$/);
  sh(`input draganddrop ${Math.round(W * 0.62)} ${Math.round(row.y)} ${Math.round(W * 0.45)} ${Math.round(row.y)} 9000 > /dev/null 2>&1 &`);
  await wait(8000);
  picture('swiped');
  await wait(6000);
  const ask = seen().find(like(/^(Cancel|Keep|Not now)$/));
  if (ask) tap(ask);
  await wait(2000);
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
