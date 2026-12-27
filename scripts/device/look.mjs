/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { W, find, go, picture, sh, tap, use, wait, words } from './phone.mjs';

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
  tap(await find(/^Set 1 done$/));
  await wait(2500);
  await press(/^End$/);
  const slide = await find(/^Slide to finish$/);
  await wait(2000);
  picture('end-sheet');
  console.log(`the sheet says: ${words()}`);
  // Held at a few places on the way, for pictures.
  const at = (f) => Math.round(slide.x0 + 32 * dp + (slide.x1 - slide.x0 - 64 * dp) * f);
  const finger = (what, x) => sh('input', 'motionevent', what, String(x), String(Math.round(slide.y)));
  const close = [0, slide.y0 - 14 * dp, W, slide.y1 - slide.y0 + 28 * dp];
  finger('DOWN', at(0));
  for (const f of [0.02, 0.1, 0.3, 0.6, 0.84]) {
    finger('MOVE', at(f));
    await wait(1500);
    if (f === 0.3) picture('sliding');
    picture(`sliding-${Math.round(f * 100)}`, undefined, close);
  }
  finger('MOVE', at(0.2));
  finger('UP', at(0.2));
});
