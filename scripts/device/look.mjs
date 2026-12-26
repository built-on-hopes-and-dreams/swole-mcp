/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { execFileSync } from 'node:child_process';
import { H, W, drag, find, go, like, picture, seen, sh, tap, type, use, wait } from './phone.mjs';

const back = () => sh('input', 'keyevent', '4');
const press = async (what) => {
  tap(await find(what));
  await wait(1300);
};
const cell = (name) => seen().filter((n) => n.kind.includes('EditText')).findLastIndex(like(name));

await use(async () => {
  go('/profile/themes');
  await press(/^Orchid$/);
  const list = async (name) => {
    await find(/^Search exercises$/);
    await wait(3500);
    picture(name);
  };
  go('/exercise/progression?id=cat-bench');
  await find(/^Next session$/i);
  await wait(3000);
  await press(/^Set scheme$/);
  await wait(2500);
  for (let i = 0; i < 2; i++) drag(W * 0.1, H * 0.75, W * 0.1, H * 0.25, 500);
  await wait(2000);
  picture('rule-scheme-further');
  back();
  await wait(1500);
  // People, found by name: made-up ones.
  execFileSync('node', ['--conditions=@swole/source', '--import', 'tsx', 'scripts/device/friends.mjs'], { stdio: 'inherit' });
  go('/social/search');
  await wait(4000);
  await type(0, 'ines');
  await wait(4000);
  picture('people-search');
  // The exercise list from a template, and the space under the filters while it scrolls.
  go('/library/templates');
  await press(/^New template$/);
  await press(/^Add exercise$/);
  await list('template-list');
  drag(W * 0.5, H * 0.8, W * 0.5, H * 0.45, 600);
  await wait(2500);
  picture('under-the-filters', undefined, [0, H * 0.18, W, H * 0.24]);
  back();
  await wait(1500);
  go('/workout/start');
  await press(/Upper and core$/);
  await press(/^Start workout$/);
  await find(/^End$/);
  await wait(2500);
  // From a superset.
  await press(/^Superset$/);
  await press(/^Add another exercise$/);
  await list('superset-list');
  back();
  await wait(1500);
  // The set's sheet with the whole keyboard on the screen, both tabs.
  sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1');
  tap(await find(/^Set 1 done$/));
  await wait(2500);
  await press(/^Set 1\b.*Options$/);
  await press(/^Set settings$/);
  await wait(1500);
  const top = () => seen().find(like(/^Performance$/)).y0;
  const before = top();
  picture('sheet-before-the-keyboard');
  tap(seen().filter((n) => n.kind.includes('EditText'))[cell(/^(Note|Felt easy)/)]);
  await wait(4000);
  picture('sheet-with-the-keyboard');
  sh('input', 'text', 'Felt%seasy');
  await wait(2500);
  picture('sheet-typed');
  await press(/^Performance$/);
  await wait(3000);
  picture('sheet-keyboard-gone');
  console.log(`the sheet's top before and after the keyboard: ${before} ${top()}`);
  if (top() !== before) throw new Error('the sheet did not come back to its height');
  sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '0');
});
