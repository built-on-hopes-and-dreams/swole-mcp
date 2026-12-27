/**
 * Finishing an exercise in the running workout moves on to the next one (docs/features/workout.md), whatever the fingers do
 * around the tick. On a connected emulator (.github/workflows/device.yml), with the made-up lifter's plan. Every case is tried
 * and told before a fault ends the run.
 *   node scripts/device/advance.mjs <folder for the pictures>
 */
import { PLAN } from './lifter.mjs';
import { H, W, find, go, like, open, picture, restarted, seen, sh, tap, use, wait } from './phone.mjs';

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
      tap(await find(/^Set 3 done$/));
      tap(await find(/^Reset$/));
    } else return find(/^Set 3 done$/);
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

await use(async () => {
  go('/workout/start');
  tap(await find(new RegExp(`${PLAN}$`)));
  tap(await find(/^Start workout$/i));
  await find(/^End$/i);
  await wait(3000);
  for (const set of [1, 2]) {
    tap(await find(new RegExp(`^Set ${set} done$`)));
    await wait(1500);
  }
  const scroll = swipe(W * 0.5, H * 0.75, W * 0.5, H * 0.55, 150);

  await moves('only the tick', (tick) => tap(tick));
  await moves('a scroll 0.2 s after', (tick) => tapThen(tick, 0.2, scroll));
  await moves('a scroll 0.45 s after', (tick) => tapThen(tick, 0.45, scroll));
  await moves('a scroll 1.5 s after', (tick) => tapThen(tick, 1.5, scroll));
  await moves('a touch on nothing 0.3 s after', (tick) => tapThen(tick, 0.3, `input tap ${Math.round(W * 0.5)} ${Math.round(H * 0.96)}`));
  await moves('a slow finger 0.2 s after', (tick) => tapThen(tick, 0.2, swipe(W * 0.5, H * 0.75, W * 0.5, H * 0.6, 1600)));
  await moves('typing the reps, then the tick', async (tick) => {
    const reps = seen().filter((f) => f.kind.includes('EditText') && Math.abs(f.y - tick.y) < 30).at(-1);
    tap(reps ?? { x: W * 0.62, y: tick.y });
    await wait(2500);
    picture('the-pad');
    tap(await find(/^Set 3 done$/));
  });
  await moves('typing the reps, the tick, then a scroll', async (tick) => {
    tap({ x: W * 0.62, y: tick.y });
    await wait(2500);
    tapThen(await find(/^Set 3 done$/), 0.3, scroll);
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
});
if (faults.length) {
  console.log(`FAULTS:\n${faults.join('\n')}`);
  process.exitCode = 1;
}
