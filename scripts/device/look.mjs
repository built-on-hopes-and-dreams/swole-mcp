/**
 * The screens whose look is being settled, on a connected emulator (.github/workflows/look.yml). Changing what
 * is listed here and pushing takes the pictures; `settings.mjs` and the other rounds check the finished thing.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { execFileSync } from 'node:child_process';
import { NEWCOMER } from './lifter.mjs';
import { APP, H, W, drag, find, go, picture, sh, tap, type, use, wait } from './phone.mjs';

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

/** The page a little further down. */
const down = async (name, by) => {
  drag(W * 0.03, H * 0.75, W * 0.03, H * (0.75 - by), 700);
  await wait(1500);
  picture(name);
};
const seed = (script) => execFileSync('node', ['--conditions=@swole/source', '--import', 'tsx', `scripts/device/${script}.mjs`], { stdio: 'inherit' });

seed('newcomer');
await use(async () => {
  await show('network-new', '/network', /^Find friends$/);
  await show('activity-new', '/social/activity', /^Nothing yet$/);
}, NEWCOMER);
sh('pm', 'clear', APP);
seed('friends');
await use(async () => {
  await show('network', '/network', /^Heavy lower$/);
  await down('network-lower', 0.45);
  await show('activity', '/social/activity', /^Ines Vidal$/);
  await show('search', '/social/search', /^Find people$/);
  await type(0, 'maya');
  await find(/^Maya Rao/);
  await wait(1500);
  picture('search-found');
  await show('board', '/social/leaderboard', /^This week$/);
  await show('friend', '/social/u/mayalifts', /^Maya Rao/);
  await wait(2000);
  await down('friend-lower', 0.4);
  await show('progress', '/progress', /^Duration$/);
  await show('themes', '/profile/themes', /^Themes$/);
  tap(await find(/^Slate$/));
  await wait(1500);
  await show('slate-network', '/network', /^Heavy lower$/);
  await down('slate-network-lower', 0.45);
  await show('slate-activity', '/social/activity', /^Activity$/);
  await show('slate-board', '/social/leaderboard', /^This week$/);
  await show('slate-network-read', '/network', /^Heavy lower$/);
  tap(await find(/^View post$/));
  await wait(2500);
  picture('slate-post-opened');
});
