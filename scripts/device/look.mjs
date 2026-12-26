/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { H, W, drag, find, go, like, picture, seen, sh, tap, use, wait } from './phone.mjs';

const back = () => sh('input', 'keyevent', '4');
const has = (what) => seen().some(like(what));

await use(async () => {
  // Closing an exercise over Library by a drag, then a tap on the page behind: lost once, or for good?
  let lost = 0;
  let stuck = 0;
  for (let round = 1; round <= 12; round++) {
    go('/library');
    await wait(1200);
    tap(await find(/^Barbell Bench Press - Medium Grip,/));
    const tabs = await find(/^Your stats/);
    drag(W * 0.5, tabs.y - H * 0.08, W * 0.5, H * 0.9, 250);
    await wait(round % 2 ? 1500 : 300);
    const all = await find(/^See all exercises$/i);
    let taps = 0;
    for (; taps < 4; ) {
      tap(all);
      taps++;
      await wait(2500);
      if (has(/^Search/i)) break;
    }
    const got = has(/^Search/i);
    console.log(`close ${round}: ${got ? `answered tap ${taps}` : 'never answered'}`);
    if (got && taps > 1) lost++;
    if (!got) {
      stuck++;
      picture(`stuck-${round}`);
    }
    back();
    await wait(1500);
  }
  console.log(`close: ${lost} times a tap was lost, ${stuck} times for good`);
});
