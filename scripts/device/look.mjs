/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { W, find, go, like, picture, scrollTo, seen, sh, tap, use, wait } from './phone.mjs';

const back = () => sh('input', 'keyevent', '4');
const press = async (what) => {
  tap(await find(what));
  await wait(1300);
};
const show = async (name, path, what) => {
  go(path);
  await find(what, { ms: 60_000 });
  await wait(1800);
  picture(name);
};

// Switches, wells, the measuring pictures and the short consent, in Orchid (ADR 0090 to 0092).
await use(async () => {
  go('/profile/themes');
  await press(/^Orchid$/);
  await show('sites', '/profile/sites', /^Days between rounds$/);
  for (const site of [/^Chest$/, /^Waist at navel$/]) {
    const name = await scrollTo(site, 0.3);
    tap(seen().filter(like(/^Track$/)).sort((a, b) => Math.abs(a.y - name.y) - Math.abs(b.y - name.y))[0]);
    await wait(900);
  }
  for (const side of [/^left, flexed$/, /^right, flexed$/]) {
    tap(await scrollTo(side, 0.3));
    await wait(900);
  }
  await show('measure', '/body/measure', /^Weight \(/);
  await show('privacy', '/social/privacy', /^Private$/);
  const search = await find(/^Show me in search/);
  tap({ ...search, x: W * 0.86 });
  await wait(1500);
  picture('privacy-switched');
  await show('progression', '/exercise/progression?id=cat-bench', /^Next session$/i);
  await scrollTo(/^Set scheme/, 0.4);
  picture('progression-2');
  await show('weigh-in', '/body/weigh', /^Weight \(/);
  back();
  await show('quick', '/diet/quick', /^Energy/);
  // The made-up lifter has agreed already: they withdraw, and are asked again.
  go('/profile/lifestyle');
  tap(await scrollTo(/^Withdraw consent$/, 0.6));
  await wait(1500);
  picture('withdraw');
  await press(/^Withdraw$/);
  await show('consent', '/lifestyle', /^What Lifestyle keeps$/);
  await press(/^Your rights$/);
  picture('rights');
});
