/**
 * An exercise's history on the phone (training.mjs, look.mjs), opened over a running workout: a tap on a session opens that workout with
 * this exercise's card at the top, and Back leads through the history to the running workout, as it was. Says what is wrong.
 */
import { H, find, go, like, picture, scrollTo, seen, sh, tap, wait } from './phone.mjs';

const back = async () => {
  sh('input', 'keyevent', '4');
  await wait(2500);
};

export async function history() {
  const wrong = [];
  await find(/^End$/);
  const done = () => seen().filter(like(/, \d+ of \d+ sets? done/)).map((n) => n.says.match(/, (\d+ of \d+)/)[1]).join();
  const before = done();
  // The last exercise of a push day: its card is far from the top of that workout.
  go('/exercise/cat-triceps-pushdown');
  tap(await find(/^Your history$/));
  await find(/^Push day, \w{3}, \d+ \w{3}/);
  await wait(1500);
  picture('history');
  // The weights never went up, so the first time holds the records.
  const session = await scrollTo(/^Push day, .*Set 1 25 kg × 12 reps, Gold medal/, 0.35, 0.95);
  await wait(800);
  picture('history-medals');
  tap(session);
  await find(/^Triceps Pushdown, 3 sets/);
  await wait(3500);
  picture('history-opens-the-workout');
  const card = seen().find(like(/^Triceps Pushdown, 3 sets/));
  if (!card || card.y0 > H * 0.25) wrong.push(`the workout opened with the exercise ${card ? `at ${Math.round((card.y0 / H) * 100)}% of the screen` : 'out of sight'}, not at the top`);
  else if (!seen().some((n) => n.y > card.y && /^Set 1/.test(n.says))) wrong.push('its card is not open');
  await back();
  if (!seen().some(like(/^Push day, \w{3}, \d+ \w{3}/))) wrong.push('Back did not return to the history');
  await back();
  await find(/^End$/).catch(() => wrong.push('Back did not return to the running workout'));
  if (done() !== before) wrong.push(`the running workout changed: ${before} before, ${done()} after`);
  picture('back-in-the-running-workout');
  return wrong;
}
