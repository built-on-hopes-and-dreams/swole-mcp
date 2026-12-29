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
/** The hint of the box the keyboard types into, or last did: it changes when another box gets the caret. */
const typesInto = () => sh('dumpsys', 'input_method').match(/hintText=(.*?) label=/)?.[1] ?? '';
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
  // A note being typed lets go of the caret with its tab, and no box behind the sheet gets it. With the phone's own keyboard up, as a user has it.
  sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1');
  for (let i = 1; i <= 3; i++) {
    tap(await find(/^Set settings$/));
    await wait(1200);
    tap(await find(/^Note$/, { kind: 'EditText' }));
    await wait(3000);
    const note = typesInto();
    expect(/^Felt easy/.test(note), `the note never got the caret, "${note}" has it (${i})`);
    tap(await find(/^Performance$/));
    for (const until = Date.now() + 4000; Date.now() < until; await wait(300)) {
      const now = typesInto();
      expect(now === note, `the caret went to "${now}" when the note's tab was left (${i})`);
    }
    console.log(`the caret stayed out of the boxes behind the sheet, ${i}`);
  }
  sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '0');
  await back();

  tap(await scrollTo(/^More$/, -0.2));
  await find(/^Replace exercise$/);
  await wait(800);
  picture('exercise-menu');
  // Its text, not its name for a screen reader.
  expect(!seen().some((n) => n.text === 'Exercise'), "the menu's own name lies over the card");
  await back();
}
