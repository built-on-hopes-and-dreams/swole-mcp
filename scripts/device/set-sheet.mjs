/**
 * In a running workout, on its open exercise card: a set still to do opens on its settings alone; a done one has two
 * tabs, Performance first, at one height; and the exercise's menu shows only its choices. Leaves set 1 done.
 */
import { find, like, picture, scrollTo, seen, sh, tap, wait, words } from './phone.mjs';

const on = (what) => seen().some(like(what));
const expect = (ok, why) => {
  if (!ok) throw new Error(`${why}. On the screen: ${words()}`);
};
const sheet = async (n) => {
  tap(await scrollTo(new RegExp(`^Set ${n}\\b.*\\. Options$`), 0.2));
  await find(/^Done$/);
  await wait(1500);
};
/** The boxes that have the caret now, as Android names them. */
const caret = () => sh('dumpsys', 'activity', 'top').split('\n').filter((l) => /EditText\{\S+ \S+ \.F/.test(l)).map((l) => l.match(/EditText\{(\S+)/)[1]);
const back = async () => {
  sh('input', 'keyevent', '4');
  await wait(1500);
};

export async function setSheet() {
  await sheet(1);
  picture('set-sheet-to-do');
  expect(on(/^Rest after$/) && !on(/^(Performance|Set settings)$/), 'a set still to do has tabs, or no settings');
  await back();

  tap(await find(/^Set 1 done$/));
  await wait(2500);
  await sheet(1);
  picture('set-sheet-performance');
  expect(on(/^Performance$/) && on(/^Set settings$/), 'a done set has no tabs');
  expect(!on(/^Rest after$/), 'a done set does not open on its performance');
  const top = () => seen().find(like(/^Performance$/)).y0;
  const at = top();
  tap(await find(/^Set settings$/));
  await wait(1200);
  expect(top() === at, `the sheet moved with its tab: from ${at} to ${top()}`);
  picture('set-sheet-settings');
  expect(on(/^Rest after$/) && on(/^Delete set$/), "the settings tab lacks the set's settings");
  tap(await find(/^Performance$/));
  await wait(1200);
  expect(!on(/^Rest after$/), 'the performance tab still shows the settings');
  // A note being typed lets go of the caret with its tab, and no box behind the sheet gets it.
  for (let i = 1; i <= 3; i++) {
    tap(await find(/^Set settings$/));
    await wait(1200);
    tap(await find(/^Note$/, { kind: 'EditText' }));
    await wait(1500);
    const [note, ...more] = caret();
    expect(note && !more.length, `the note never got the caret (${i})`);
    tap(await find(/^Performance$/));
    const others = new Set();
    for (const until = Date.now() + 2500; Date.now() < until; ) for (const id of caret()) if (id !== note) others.add(id);
    expect(!others.size, `the caret went to another box when the note's tab was left (${i})`);
    expect(!caret().length, `the caret stayed after the note's tab was left (${i})`);
  }
  await back();

  tap(await scrollTo(/^More$/, -0.2));
  await find(/^Replace exercise$/);
  await wait(800);
  picture('exercise-menu');
  // Its text, not its name for a screen reader.
  expect(!seen().some((n) => n.text === 'Exercise'), "the menu's own name lies over the card");
  await back();
}
