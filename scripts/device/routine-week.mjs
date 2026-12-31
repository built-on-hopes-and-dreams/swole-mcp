/**
 * A routine's week with a hundred templates: the form holds seven days and no template until one is placed, a tap on a day finds one of
 * the hundred by its name, several days take it together, and nothing is wider than the phone. Run in the `settings` round, after hundred.mjs.
 */
import { LONG } from './lifter.mjs';
import { H, find, go, like, pastEdges, picture, seen, sh, tap, type, wait, words } from './phone.mjs';

const expect = (ok, why) => {
  if (!ok) throw new Error(`${why}. On the screen: ${words()}`);
};
const open = async (what) => {
  tap(await find(what));
  await find(/^Workout on$/i);
  await wait(1200);
};

/** `name` leads the pictures' names. Leaves the form unsaved, thrown away. */
export async function routineWeek(name) {
  const faults = [];
  const cut = (title) => faults.push(...pastEdges(title).map((w) => `${name}: cut off or about to be: ${w}`));
  go('/routine/edit');
  await find(/^Monday, Rest day$/);
  await wait(1200);
  picture(`${name}-empty`);
  const form = seen();
  expect(!form.some(like(/^Session \d/)), 'a template that no day has stands in the form');
  const days = form.filter(like(/^\w+day, Rest day$/));
  expect(days.length === 7 && Math.max(...days.map((d) => d.y1)) < H * 0.8, 'the seven days are not all in view as the form opens');

  await open(/^Monday, /);
  await find(/^Session \d+, /);
  picture(`${name}-sheet`);
  cut(/^Workout on$/i);
  tap(await find(/^For, Thursday/));
  await find(/^Mon, Thu$/);
  // With the phone's own keyboard up, as a user has it: what is found stands above it.
  sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1');
  try {
    await type(seen().filter((n) => n.kind.includes('EditText')).findIndex(like(/^Search/)), 'session 57');
    await wait(2500);
    const row = await find(/^Session 57, /);
    expect(row.y1 < H * 0.6, 'what was found lies under the keyboard');
    picture(`${name}-search`);
  } finally {
    sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '0');
  }
  const found = seen().filter(like(/^Session \d+, /));
  expect(found.length === 1 && /^Session 57,/.test(found[0].says || found[0].text), 'the search does not find the one it names');
  tap(found[0]);
  await find(/^Monday, Session 57$/);

  await open(/^Saturday, /);
  await type(seen().filter((n) => n.kind.includes('EditText')).findIndex(like(/^Search/)), 'finisher');
  await find(new RegExp(`^${LONG}, `));
  cut(/^Workout on$/i);
  tap(await find(new RegExp(`^${LONG}, `)));
  await find(new RegExp(`^Saturday, ${LONG}$`));
  await wait(1200);
  picture(`${name}-placed`);
  cut(/^Schedule$/);
  expect(seen().some(like(/^Session 57, Mon, Thu$/)), 'the template with its days is not under the week');

  // From its row a day is taken or given right there; Rest day empties all of its days.
  await open(/^Session 57, Mon, Thu$/);
  tap(await find(/^For, Thursday/));
  await find(/^Monday$/);
  sh('input', 'keyevent', '4');
  await find(/^Thursday, Rest day$/);
  await open(/^Session 57, Monday$/);
  tap(await find(/^For, Thursday/));
  await find(/^Mon, Thu$/);
  tap(await find(/^Rest day$/));
  await find(/^Monday, Rest day$/);
  await find(/^Thursday, Rest day$/);
  sh('input', 'keyevent', '4');
  tap(await find(/^Throw away$/));
  await wait(1500);
  return faults;
}
