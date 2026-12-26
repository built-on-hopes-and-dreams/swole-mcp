/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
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
  const search = async (words) => {
    await type(cell(/^(Search exercises|Name, muscle)/), words);
    await wait(3500);
  };
  go('/workout/start');
  await press(/Upper and core$/);
  await press(/^Start workout$/);
  await find(/^End$/);
  await wait(2500);
  await press(/^More$/);
  await press(/^Replace exercise$/);
  await list('replace');
  back();
  await wait(1500);
  await press(/^Add( exercise)?$/);
  await list('add');
  await search('db chest');
  picture('add-search');
  await search('wwwwwwjjjjjj');
  picture('add-nothing');
  await find(/^Create “wwwwwwjjjjjj”$/);
  await search('squat');
  await press(/^Equipment: /);
  await wait(2000);
  picture('add-filter-list');
  back();
  await wait(1500);
  drag(W * 0.5, H * 0.8, W * 0.5, H * 0.4, 400);
  await wait(2500);
  picture('add-scrolled');
  await press(/^New exercise$/);
  await find(/^Add muscles$/);
  back();
  await wait(1500);
  go('/library/exercises');
  await list('library');
  await press(/^(Favourite) /);
  await wait(1500);
  picture('library-starred');
});
