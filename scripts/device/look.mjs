/**
 * The screens whose look is being settled, on a connected emulator (.github/workflows/look.yml). Changing what
 * is listed here and pushing takes the pictures; `settings.mjs` and the other rounds check the finished thing.
 *   node scripts/device/look.mjs <folder for the pictures>
 */
import { spawn } from 'node:child_process';
import { H, W, drag, find, go, like, picture, seen, tap, use, wait } from './phone.mjs';

/** One step that fails costs its own pictures, not the rest. */
const step = async (what, run) => {
  try {
    await run();
  } catch (e) {
    console.log(`FAULT in ${what}: ${e.message}`);
    process.exitCode = 1;
  }
};
const card = (n) => [0, Math.max(0, n.y0 - 40), W, Math.min(H * 0.55, H - n.y0)];

await use(async () => {
  go('/workout/start');
  tap(await find(/Upper and core$/));
  tap(await find(/^Start workout$/));
  await find(/^End$/);
  await wait(2500);
  // Done, undone, and one with a value being typed.
  const typing = async (what) => {
    const at = async () => {
      const row = await find(/^Set 3 done$/);
      return seen().find((n) => n.kind.includes('EditText') && Math.abs(n.y - row.y) < 20);
    };
    const before = await at();
    tap(before);
    await wait(2500);
    const after = await at();
    const pad = seen().find(like(/^Next$/));
    picture(`typing-${what}`);
    console.log(`typing ${what}: the cell was at ${before?.y0}-${before?.y1}, is at ${after?.y0}-${after?.y1}, the pad starts at ${pad?.y0}`);
    if (!pad || !after || after.y1 > pad.y0) throw new Error('the pad covers the cell');
    tap(await find(/^Done$/));
    await wait(1500);
  };
  await step('typing before anything', () => typing('first'));
  await step('two sets done', async () => {
    for (const n of [1, 2]) {
      tap(await find(new RegExp(`^Set ${n} done$`)));
      await wait(1500);
    }
  });
  await step('typing after two sets', () => typing('after-sets'));
  for (const theme of ['Orchid', 'Volt']) {
    await step(theme, async () => {
      go('/profile/themes');
      tap(await find(new RegExp(`^${theme}$`)));
      await wait(1200);
      go('/workout/active');
      await find(/^End$/);
      await wait(1500);
      // The clock runs on without the rest bar's movement hiding anything.
      picture(`${theme}-rows`);
      const row = await find(/^Set 1 done$/);
      picture(`${theme}-rows-close`, undefined, card(row));
      // Held and pulled left, the finger still down.
      const y = String(Math.round(row.y));
      const x = Math.round(W * 0.5);
      const finger = spawn('adb', ['shell', `input motionevent DOWN ${x} ${y}; sleep 0.7; for i in 1 2 3 4 5 6 7 8; do input motionevent MOVE $((${x} - i * 32)) ${y}; done; sleep 4; input motionevent MOVE ${x} ${y}; input motionevent UP ${x} ${y}`]);
      await wait(3500);
      picture(`${theme}-swiped`, undefined, card(row));
      await new Promise((r) => finger.on('exit', r));
      await wait(1200);
      await typing(`${theme}-after-a-swipe`);
    });
  }
  await step('the form', async () => {
    go('/exercise/edit');
    tap(await find(/^Save$/));
    await wait(1500);
    picture('exercise-says-what-is-missing');
    if (!seen().some(like(/^Give it a name$/))) throw new Error('nothing said why it did not save');
  });
});
