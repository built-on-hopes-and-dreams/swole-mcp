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
/** The page a little further down, so something is under the glass. */
const down = async (name, by) => {
  drag(W * 0.03, H * 0.75, W * 0.03, H * (0.75 - by), 700);
  await wait(1500);
  picture(name);
};

/** A close look at the strip of the screen around something. */
const close = (name, n, over = 0.02, high = 0.14) => picture(name, undefined, [0, Math.max(0, n.y0 - H * over), W, H * high]);

const seed = (script) => execFileSync('node', ['--conditions=@swole/source', '--import', 'tsx', `scripts/device/${script}.mjs`], { stdio: 'inherit' });

seed('newcomer');
await use(async () => {
  await show('network-new', '/network', /^Find friends$/);
}, NEWCOMER);
sh('pm', 'clear', APP);
seed('friends');
await use(async () => {
  await show('network', '/network', /Heavy lower/);
  await down('network-2', 0.5);
  await show('requests', '/social/requests', /^Ines Vidal/);
  await show('friend', '/social/u/mayalifts', /^Maya Rao/);
  await wait(2000);
  await down('friend-lower', 0.5);
  await show('friends', '/social/friends', /^Maya Rao/);
  await show('notifications', '/social/notifications', /^Notifications$/);
  await show('board', '/social/leaderboard', /^This week$/);
  await show('search', '/social/search', /^Find people$/);
  await type(0, 'maya');
  await find(/^Maya Rao/);
  await wait(1500);
  picture('search-found');
  await show('qr', '/social/qr', /^Add in person$/);
});
