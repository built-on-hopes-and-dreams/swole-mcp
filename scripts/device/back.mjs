/**
 * The phone's own Back button over a drawer, on a connected emulator (.github/workflows/device.yml): an exercise
 * opened from Library, a workout opened from its records, Back. Back closes the page in front and nothing else;
 * closing the drawer under it instead left it over the app, unseen, taking every touch (ADR 0080).
 *   node scripts/device/back.mjs <folder for the pictures>
 */
import { drag, find, H, like, picture, scrollTo, seen, sh, tap, use, W, wait } from './phone.mjs';

const back = () => sh('input', 'keyevent', '4');
const EXERCISE = /, \d+ sets · /;

await use(async () => {
  tap(await find(/^(Library|Library tab)/));
  tap(await find(EXERCISE));
  tap(await find(/^Your stats/));
  await wait(1500);
  tap(await scrollTo(/^Gold: .*Open workout$/));
  await find(/^Share this exercise$/i);
  picture('workout-over-the-drawer');
  back();
  await wait(2500);
  picture('after-back');
  // The page behind takes touches: from the drawer it was opened over, and from Library once that is closed.
  await find(/^Your stats/, { ms: 20_000 });
  tap(await find(/^Your history/));
  await wait(1000);
  back();
  await wait(1500);
  if (seen().some(like(/^Your stats/))) throw new Error('Back did not close the drawer');
  // Closed by a drag, the page answers too.
  tap(await find(EXERCISE));
  const tabs = await find(/^Your stats/);
  drag(W * 0.5, tabs.y - H * 0.08, W * 0.5, H * 0.9, 250);
  await wait(1500);
  // The slow phone can lose a tap that lands while the drawer is still being taken away; a drawer left over the page takes them all.
  const all = await find(/^See all exercises$/i);
  const opened = () => seen().some(like(/^Search/i));
  for (let taps = 1; taps <= 3 && !opened(); taps++) {
    if (taps > 1) console.log(`See all: tap ${taps}`);
    tap(all);
    await wait(4000);
  }
  await find(/^Search/i);
  picture('library-answers');
});
