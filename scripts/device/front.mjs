/**
 * The app from the outside, on a connected emulator (.github/workflows/device.yml): its icon among the others,
 * and its splash screen when it is opened from there.
 *   node scripts/device/front.mjs <folder for the pictures>
 */
import { H, W, drag, find, picture, read, setUp, sh, wait } from './phone.mjs';

const SHOTS = 8;
const file = (i) => `/data/local/tmp/splash${i}.png`;

setUp();
sh('input', 'keyevent', '3');
await wait(2500);
drag(W * 0.5, H * 0.8, W * 0.5, H * 0.2, 400);
// The list still moves after it opens (its row of suggestions comes in late), so the icon is tapped only
// once two looks in a row find it in the same place; before that the tap opened the app next to it.
let icon = await find(/^Swole$/, { ms: 60_000 });
for (let i = 0, still = false; !still; i++) {
  if (i === 20) throw new Error('the list of apps never came to rest');
  await wait(1500);
  const now = await find(/^Swole$/);
  still = Math.abs(now.x - icon.x) < 2 && Math.abs(now.y - icon.y) < 2;
  icon = now;
}
picture('front-icon-among-others');
// Tapped as a finger would, since Android shows the whole splash only for an app opened from the launcher. The
// pictures are taken on the phone itself, right behind the tap.
sh(`input tap ${Math.round(icon.x)} ${Math.round(icon.y)}; for i in $(seq ${SHOTS}); do screencap -p /data/local/tmp/splash$i.png; done`);
for (let i = 1; i <= SHOTS; i++) picture(`front-opening-${i}`, read(file(i)));
