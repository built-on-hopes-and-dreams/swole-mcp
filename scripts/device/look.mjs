/**
 * The screens whose look is being settled, on a connected emulator (.github/workflows/look.yml). Changing what
 * is listed here and pushing takes the pictures; `settings.mjs` and the other rounds check the finished thing.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { execFileSync } from 'node:child_process';
import { H, W, drag, find, go, like, picture, seen, sh, tap, use, wait } from './phone.mjs';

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

const seed = (script) => execFileSync('node', ['--conditions=@swole/source', '--import', 'tsx', `scripts/device/${script}.mjs`], { stdio: 'inherit' });

/** The page further down. */
const down = async (name, by = 0.5) => {
  drag(W * 0.03, H * 0.8, W * 0.03, H * (0.8 - by), 700);
  await wait(1800);
  picture(name);
};
const slate = async () => {
  await show('themes', '/profile/themes', /^Themes$/);
  tap(await find(/^Slate$/));
  await wait(1500);
};

seed('friends');
await use(async () => {
  await show('board', '/social/leaderboard', /^This week$/);
  await wait(3000);
  picture('board-at-rest');
  await show('friend', '/social/u/mayalifts', /^Maya Rao/);
  await show('network', '/network', /^Heavy lower$/);
  for (let i = 0; i < 3 && !seen().some(like(/^Full body$/)); i++) await down(`feed-${i}`, 0.45);
  await down('feed-long', 0.2);

  // An empty workout, one exercise, one set: the summary with the template to keep.
  go('/workout/start');
  tap(await find(/^Empty workout$/));
  await find(/^End$/);
  go('/workout/add');
  tap(await find(/^Barbell Bench Press - Medium Grip/));
  tap(await find(/^Set 1 done$/));
  await wait(2500);
  tap(await find(/^End$/));
  for (let i = 0, slide; i < 5 && (slide = await find(/^Slide to finish$/, { ms: 6000 }).catch(() => null)); i++) {
    drag(slide.x0 + 30, slide.y, slide.x1 - 10, slide.y, 900 + i * 700);
    await wait(4000);
  }
  await find(/^Continue$/);
  await wait(3000);
  picture('summary-top');
  tap(await find(/^Muscles worked/));
  await wait(2000);
  picture('summary-muscles-folded');
  await down('summary-middle', 0.5);
  await down('summary-end', 0.6);
  await down('summary-very-end', 0.6);
  await slate();
  sh('input', 'keyevent', '4');
  await find(/^Continue$/);
  await wait(2500);
  picture('slate-summary-end');
  drag(W * 0.03, H * 0.25, W * 0.03, H * 0.85, 400);
  drag(W * 0.03, H * 0.25, W * 0.03, H * 0.85, 400);
  await wait(2500);
  picture('slate-summary-top');
  tap(await find(/^Continue$/));
  await wait(2000);
  await show('slate-feed', '/network', /^Heavy lower$/);
  await down('slate-feed-long', 0.45);
});
