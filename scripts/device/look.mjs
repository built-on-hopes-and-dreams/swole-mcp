/**
 * The screens whose look is being settled, on a connected emulator (.github/workflows/look.yml). Changing what
 * is listed here and pushing takes the pictures; `settings.mjs` and the other rounds check the finished thing.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { execFileSync } from 'node:child_process';
import { APP, find, go, open, picture, restarted, sh, tap, use, wait } from './phone.mjs';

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

seed('friends');
await use(async () => {
  await show('themes', '/profile/themes', /^Themes$/);
  tap(await find(/^Slate$/));
  await wait(1500);
  await show('slate-network', '/network', /^Heavy lower$/);
  await show('slate-search', '/social/search', /^Your friends$/);
  tap(await find(/^Maya Rao/));
  await wait(3000);
  picture('slate-friend');
  // Three buttons at the bottom, as on a phone that is set to them.
  sh('cmd', 'overlay', 'enable-exclusive', '--category', 'com.android.internal.systemui.navbar.threebutton');
  await wait(4000);
  sh('am', 'force-stop', APP);
  restarted();
  open();
  await find(/^Start workout$/, { ms: 120_000 });
  await wait(2000);
  picture('three-buttons-dashboard');
  await show('three-buttons-food', '/diet/day', /^Targets$/);
});
