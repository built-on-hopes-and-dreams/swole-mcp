/**
 * Finishing an exercise in the running workout moves on to the next one (docs/features/workout.md), whatever the fingers do
 * around the tick. On a connected emulator (.github/workflows/device.yml), with a plan of its own that has no rests: the rest's ring
 * moves every frame, and reading a screen with it takes this phone many seconds. Every case is tried
 * and told before a fault ends the run.
 *   node scripts/device/advance.mjs <folder for the pictures>
 */
import { execFileSync } from 'node:child_process';
import { H, W, find, go, like, open, picture, restarted, seen, sh, tap, use, wait } from './phone.mjs';

const PLAN = 'One set each';
const at = (n) => `${Math.round(n.x)} ${Math.round(n.y)}`;
const swipe = (x0, y0, x1, y1, ms) => `input swipe ${[x0, y0, x1, y1, ms].map(Math.round).join(' ')}`;
/** Both begin together on the phone, so what `later` does comes that long after the tap. */
const tapThen = (n, sec, later) => sh(`(sleep ${sec}; ${later}) & input tap ${at(n)}; wait`);
/** The cards' headers, top to bottom, and whether each card is open: an open one has its sets under it. */
const cards = () => {
  const heads = seen().filter(like(/ sets done$/)).sort((a, b) => a.y0 - b.y0);
  return heads.map((h, i) => ({ ...h, name: h.says || h.text, done: /(\d+) of \1 sets done$/.test(h.says || h.text), open: heads[i + 1] ? heads[i + 1].y0 - h.y1 > H * 0.09 : null }));
};
const told = (c) => c.map((x) => `${x.name}: ${x.open === null ? '?' : x.open ? 'open' : 'closed'}`).join(' | ');
const top = () => sh('input', 'swipe', ...[W * 0.04, H * 0.35, W * 0.04, H * 0.85, 250].map((v) => String(Math.round(v))));

/** The first exercise open with only its last set to do, and the others closed. */
async function ready() {
  for (let i = 0; i < 8; i++) {
    top();
    await wait(1500);
    const [first, ...rest] = cards();
    const other = rest.find((c) => c.open);
    if (other) {
      tap(other);
    } else if (!first.open) {
      tap(first);
    } else if (first.done) {
      tap(await find(/^Set 1 done$/));
      tap(await find(/^Reset$/));
    } else return find(/^Set 1 done$/);
    await wait(1800);
  }
  throw new Error('the cards never came to where the case begins');
}

const faults = [];
let n = 0;
/** One case: from `ready`, does `act` with the last set's tick, then looks where the cards are. */
async function moves(name, act) {
  n++;
  try {
    await act(await ready());
    await wait(5000);
    if (!seen().some(like(/ sets done$/))) throw new Error('not on the workout any more');
    top();
    await wait(1800);
    const c = cards();
    const ok = c[0].done && c[0].open === false && c[1].open === true;
    console.log(`CASE ${n} ${name}: ${ok ? 'moved on' : 'STAYED'} · ${told(c)}`);
    picture(`${name.replaceAll(/[^a-z0-9]+/gi, '-')}`);
    if (!ok) faults.push(name);
  } catch (e) {
    console.log(`CASE ${n} ${name}: could not be tried: ${e.message.slice(0, 400)}`);
    picture('not-tried');
    faults.push(`${name} (not tried)`);
  }
}

execFileSync('node', ['--conditions=@swole/source', '--import', 'tsx', '--input-type=module', '-e', `
  import { LIFTER } from './scripts/device/lifter.mjs';
  import { member } from './scripts/device/member.mjs';
  const { push } = await member(LIFTER, 'token?grant_type=password');
  const one = (exerciseId, load) => ({ exerciseId, sets: [{ values: { load, reps: 8 } }] });
  await push(['create_template', { name: '${PLAN}', exercises: [one('cat-bench', 70), one('cat-barbell-shoulder-press', 40), one('cat-triceps-pushdown', 25)] }]);
`], { stdio: 'inherit' });

await use(async () => {
  go('/workout/start');
  tap(await find(new RegExp(`${PLAN}$`)));
  tap(await find(/^Start workout$/i));
  await find(/^End$/i);
  await wait(3000);
  // From the empty middle of the "Exercises" line: a swipe that begins on a card's header can count as a tap there on this slow
  // phone, and opening a card yourself rightly wins over the move.
  const line = (await find(/^Exercises/i)).y;
  const scroll = swipe(W * 0.5, line, W * 0.5, line - H * 0.2, 150);

  await moves('only the tick', (tick) => tap(tick));
  await moves('a scroll 0.2 s after', (tick) => tapThen(tick, 0.2, scroll));
  await moves('a scroll 0.45 s after', (tick) => tapThen(tick, 0.45, scroll));
  await moves('a scroll 1.5 s after', (tick) => tapThen(tick, 1.5, scroll));
  await moves('a touch on nothing 0.3 s after', (tick) => tapThen(tick, 0.3, `input tap ${Math.round(W * 0.5)} ${Math.round(H * 0.96)}`));
  await moves('a slow finger 0.2 s after', (tick) => tapThen(tick, 0.2, swipe(W * 0.5, line, W * 0.5, line - H * 0.15, 1600)));
  await moves('typing the reps, then the tick', async (tick) => {
    const reps = seen().filter((f) => f.kind.includes('EditText') && Math.abs(f.y - tick.y) < 30).at(-1);
    tap(reps ?? { x: W * 0.62, y: tick.y });
    await wait(2500);
    picture('the-pad');
    tap(await find(/^Set 1 done$/));
  });
  await moves('typing the reps, the tick, then a scroll', async (tick) => {
    tap({ x: W * 0.62, y: tick.y });
    await wait(2500);
    tapThen(await find(/^Set 1 done$/), 0.3, scroll);
  });
  await moves('out to the home screen and back', async (tick) => {
    tapThen(tick, 0.2, 'input keyevent 3');
    await wait(3000);
    open();
  });
  await moves('Back 0.2 s after, then into the workout again', async (tick) => {
    tapThen(tick, 0.2, 'input keyevent 4');
    await wait(3000);
    go('/workout/active');
  });
  await moves('after the app was closed and opened', async () => {
    sh('am', 'force-stop', 'com.swolemcp.app');
    restarted();
    open();
    await wait(6000);
    go('/workout/active');
    await wait(3000);
    tap(await ready());
  });

  // An exercise held and dragged one place down lands there, also when the finger leaves right after its last move.
  go('/workout/active');
  await wait(2000);
  top();
  await wait(1800);
  {
    const names = () => cards().map((c) => c.name.replace(/,.*/, ''));
    const before = names();
    const [first] = cards();
    const row = (64 * Number(sh('wm', 'density').match(/(\d+)\s*$/)[1])) / 160;
    const x = Math.round(W * 0.4);
    const finger = (what, dy) => `input motionevent ${what} ${x} ${Math.round(first.y + dy)}`;
    sh(`${finger('DOWN', 0)}; sleep 2.5; ${finger('MOVE', row * 0.5)}; ${finger('MOVE', row)}; ${finger('UP', row)}`);
    await wait(2500);
    picture('an-exercise-dragged-down');
    const after = names();
    const ok = after[0] === before[1] && after[1] === before[0] && after[2] === before[2];
    console.log(`DRAG ${ok ? 'moved' : 'did not move it one down'}: ${before.join(' | ')} -> ${after.join(' | ')}`);
    if (!ok) faults.push('dragging an exercise one place down');
  }

  // The rounds after this one start their own.
  go('/workout/active');
  for (let i = 0; i < 4 && !seen().some(like(/^Workout options$/)); i++) {
    sh('input', 'swipe', ...[W * 0.04, H * 0.8, W * 0.04, H * 0.2, 250].map((v) => String(Math.round(v))));
    await wait(1200);
  }
  tap(await find(/^Workout options$/));
  tap(await find(/^Cancel workout$/));
  tap(await find(/^Discard$/));
  await wait(2000);
});
if (faults.length) {
  console.log(`FAULTS:\n${faults.join('\n')}`);
  process.exitCode = 1;
}
