/**
 * Trains with the installed app on a connected emulator (.github/workflows/device.yml): what counts, a timer
 * that speaks, a progression rule, then a workout with a superset and sets done by time, also with the
 * phone locked. Every part is looked at before a fault ends the run.
 *   node scripts/device/training.mjs <folder for the pictures>
 */
import { history } from './history.mjs';
import { PLAN } from './lifter.mjs';
import { setSheet } from './set-sheet.mjs';
import { timerSheet } from './timer-sheet.mjs';
import { H, W, alive, carry, dp, drag, find, go, like, logged, picture, scrollTo, seen, sh, tap, use, wait, words } from './phone.mjs';

const faults = [];
async function part(name, run) {
  try {
    await run();
    alive(name);
  } catch (e) {
    if (/the app (ended|froze)/.test(e.message)) throw e;
    faults.push(`${name}: ${e.message}`);
    console.log(`FAULT in ${name}: ${e.message}`);
    if (name === 'starting from the template') throw new Error(faults.join('\n')); // the rest happens in that workout
  }
}
const see = async (what, ms = 15_000) => find(what, { ms });
const back = () => sh('input', 'keyevent', '4');
const down = (by = 0.4) => drag(W * 0.06, H * 0.72, W * 0.06, H * (0.72 - by), 600);
const screen = async (name, path, what) => {
  go(path);
  await see(what);
  await wait(1200);
  picture(name);
};
/** The words the phone said, or tried to. */
const cues = () => logged(/WorkoutAlert.*cue said=/);

await use(async () => {
  await part('the body by side', async () => {
    await scrollTo(/^3D body[.,]/, 0.35);
    await wait(6000);
    picture('body-by-side');
    await scrollTo(/^Share of the work by region/, 0.3);
    await wait(500);
    picture('bars-by-side');
    if (!seen().some(like(/^Uneven: .*left/))) faults.push('no line says that one side did more');
    console.log(`by side: ${words()}`);
  });

  await part('what counts', async () => {
    await screen('what-counts', '/profile/training', /^Warm-up$/);
    tap(await see(/^Warm-up$/));
    await wait(1200);
    picture('warm-ups-count');
    tap(await see(/^Warm-up$/));
    await wait(800);
  });

  await part('timers', async () => {
    await screen('timers', '/workout/timers', /^Carry,/);
    tap(await see(/^Carry,/));
    await see(/^What it says$/i, 20_000).catch(() => {});
    await wait(1500);
    picture('timer-edit');
    down();
    await wait(900);
    picture('timer-edit-checkpoints');
    down();
    await wait(900);
    picture('timer-edit-says');
    tap(await see(/^Save$/i));
    await wait(1500);
    picture('timers-after-saving');
    if (!seen().some(like(/^Carry, .*goal 1:00/i))) faults.push('the saved timer is not in the list');
  });

  await part('a progression rule', async () => {
    await screen('rule', '/exercise/progression?id=cat-bench', /^Next session$/i);
    console.log(`rule: ${words()}`);
    if (!seen().some((n) => n.kind.includes('EditText') && n.text === '2.5')) faults.push('the load increment does not show as 2.5');
    const pick = async (from, to, name) => {
      tap(await see(new RegExp(`^Type: ${from}`)));
      // The list fades in; an emulator draws that slowly.
      await wait(name === 'linear' ? 3000 : 700);
      if (name === 'linear') picture('rule-dropdown');
      tap(await see(new RegExp(`^${to}`)));
      await wait(900);
      picture(`rule-${name}`);
    };
    for (const [about, name] of [[/^About Deload$/, 'rule-info-deload'], [/^About Progression type$/, 'rule-info']]) {
      tap(await see(about));
      await wait(3500);
      picture(name);
      back();
      await wait(1500);
    }
    await pick('Double', 'Linear progression', 'linear');
    await pick('Linear', 'Rep progression', 'rep');
    await pick('Rep', 'Capped progression', 'capped');
    await pick('Capped', 'Double progression', 'double');
    tap(await scrollTo(/^Set scheme$/, 0.3));
    await wait(900);
    down(0.4);
    await wait(900);
    picture('rule-set-scheme');
    tap(await scrollTo(/^Set scheme$/, -0.2));
    await wait(600);
    tap(await see(/^Save$/i));
    await wait(1500);
    await screen('exercise-progression', '/exercise/cat-bench', /^Your settings$/i).catch(() => {});
    down(0.5);
    await wait(900);
    picture('exercise-progression-row');
    back();
    await wait(1200);
    // Nothing but time: a kind without a load.
    await screen('rule-plank', '/exercise/progression?id=cat-plank', /^Next session$/i);
    back();
    await wait(1200);
    await screen('exercise-settings', '/exercise/cat-plank', /^Your settings$/i).catch(() => {});
    down(0.5);
    await wait(900);
    picture('exercise-settings-timer');
    back();
    await wait(1200);
  });

  await part('starting from the template', async () => {
    go('/workout/start');
    tap(await see(new RegExp(`${PLAN}$`)));
    await see(/^Start workout$/i);
    await wait(1200);
    picture('template');
    tap(await see(/^Start workout$/i));
    await see(/^End$/i);
    await wait(2500);
    picture('workout');
    console.log(`workout: ${words()}`);
    if (!seen().some(like(/^Increment$/i))) faults.push('the rule did not say what it did on the card');
  });

  await part("an exercise's history", async () => {
    faults.push(...(await history()).map((w) => `an exercise's history, ${w}`));
  });

  await part("the timer's sheet", async () => {
    faults.push(...(await timerSheet()).map((w) => `the timer's sheet, ${w}`));
  });

  await part("a set's sheet", async () => {
    await setSheet();
    // Back to the top, where the rest begins.
    for (let i = 0; i < 4; i++) down(-0.25);
    await wait(800);
  });

  await part('a superset', async () => {
    tap(await scrollTo(/^Superset: A /, 0.2));
    await wait(1500);
    await scrollTo(/^Add round$/i, 0.2).catch(() => {});
    picture('superset');
    drag(W * 0.06, H * 0.4, W * 0.06, H * 0.6, 500);
    await wait(800);
    tap(await see(/^Order of the sets$/i));
    await wait(1500);
    picture('superset-order');
    // Where they stand once the sheet has stopped: on this slow phone it is still on its way up.
    const sets = () => seen().filter(like(/^[AB], .*set 1/i)).sort((a, b) => a.y - b.y);
    let rows = sets();
    for (let i = 0, before; i < 12; i++) {
      await wait(1000);
      [before, rows] = [rows, sets()];
      if (rows.length > 1 && rows.every((n, k) => n.y === before[k]?.y)) break;
    }
    if (rows.length < 2) throw new Error(`the order sheet shows ${words()}`);
    const [first, second] = rows;
    carry(first.x1 - dp(15), first.y, second.y + (second.y1 - second.y0) * 0.4);
    await wait(1200);
    picture('superset-reordered');
    const after = seen().filter(like(/^[AB], .*set 1/i)).sort((a, b) => a.y - b.y);
    if (!/^B/.test(after[0]?.says ?? '')) faults.push(`dragging a set by its grip did not move it: ${after.map((n) => n.says).join(' / ')}`);
    tap(await see(/^Done$/i));
    await wait(1500);
    picture('superset-in-its-new-order');
    tap(await see(/^Exercises in it$/i));
    await wait(1500);
    picture('superset-exercises');
    back();
    await wait(1000);
  });

  await part('timing a plank', async () => {
    tap(await scrollTo(/^Plank, 0 of 2/, 0.2));
    await wait(1500);
    tap(await scrollTo(/^Time the next set$/i, 0.2));
    await wait(1500);
    picture('which-timer');
    // The timer's row in the sheet; the exercise behind it is "Plank, 0 of 2 sets done".
    tap(await see(/^Plank, Stopwatch/));
    await wait(1800);
    picture('get-into-place');
    await wait(15_000);
    picture('timing-a-set');
    tap(await find(/^Stop and log$/i, { once: true }));
    await wait(1500);
    picture('timed-set-logged');
    if (!seen().some(like(/^Plank, 1 of 2/))) faults.push('the timed set was not ticked');
    const said = cues();
    console.log(`said: ${said.length}\n${said.join('\n')}`);
    if (!said.length) faults.push('no cue was reached while timing the plank');
  });

  await part('a carry with the phone locked', async () => {
    tap(await scrollTo(/^Farmer.s Walk, 0 of 2/, 0.2));
    await wait(1500);
    const card = await scrollTo(/^Farmer.s Walk, 0 of 2/, 0.2);
    drag(W * 0.06, H * 0.7, W * 0.06, H * 0.5, 600);
    await wait(900);
    // The plank's card above has the same button.
    const head = seen().find(like(/^Farmer.s Walk, 0 of 2/)) ?? { y: card.y - H * 0.2 };
    const start = seen().filter(like(/^Time the next set$/i)).find((n) => n.y > head.y);
    if (!start) throw new Error(`no way to time the carry. On the screen: ${words()}`);
    const before = cues().length;
    tap(start);
    await wait(1500);
    tap(await see(/^Carry,/));
    await wait(800);
    sh('input', 'keyevent', '26');
    await wait(24_000);
    const said = cues().slice(before);
    console.log(`said with the phone locked: ${said.length}\n${said.join('\n')}`);
    if (!said.length) faults.push('nothing was said with the phone locked');
    for (const l of said) if (Number(l.match(/late=(-?\d+)/)?.[1]) > 1500) faults.push(`a cue came late: ${l}`);
    sh('input', 'keyevent', '224');
    await wait(1000);
    sh('wm', 'dismiss-keyguard');
    await wait(1500);
    picture('carry-after-unlocking');
    tap(await find(/^Stop and log$/i, { once: true }));
    await wait(1500);
    picture('carry-logged');
  });

  await part('ending it', async () => {
    tap(await see(/^End$/i));
    await see(/^Slide to finish$/i);
    picture('end');
    // Until it holds: on a phone this slow a drag can lose its middle.
    for (let i = 0, slide; i < 4 && (slide = seen().find(like(/^Slide to finish$/i))); i++) {
      drag(slide.x0 + dp(11), slide.y, slide.x1 - dp(4), slide.y, 900 + i * 700);
      await wait(4000);
    }
    await see(/^Continue$/i);
    picture('recap');
    down();
    await wait(1200);
    picture('recap-exercises');
  });

  if (faults.length) throw new Error(faults.join('\n'));
});
