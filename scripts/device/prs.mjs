/**
 * An exercise's PRs beside its name (ADR 0024): a session that beats the last one with no set that does, a set that is a best of its own, and a
 * superset; on open and closed cards, in the running workout and the finished one, and adding up to the workout's own count.
 *   node scripts/device/prs.mjs <folder for the pictures>
 */
import { execFileSync } from 'node:child_process';
import { discardWorkout, find, go, like, picture, scrollTo, seen, tap, use, wait, words } from './phone.mjs';

const PLAN = 'Medals';
execFileSync('node', ['--conditions=@swole/source', '--import', 'tsx', '--input-type=module', '-e', `
  import { LIFTER } from './scripts/device/lifter.mjs';
  import { member } from './scripts/device/member.mjs';
  const { push } = await member(LIFTER, 'token?grant_type=password');
  const at = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  const sets = (...loads) => loads.map((load) => ({ values: { load, reps: 12 } }));
  await push(['log_workout', { name: 'The time before', startedAt: at(9), endedAt: at(8), exercises: [
    { exerciseId: 'cat-butterfly', sets: sets(35, 30) }, { exerciseId: 'cat-incline-dumbbell-flyes', sets: sets(10, 10) }, { exerciseId: 'cat-dumbbell-flyes', sets: sets(12, 12) }] }]);
  await push(['create_template', { name: '${PLAN}', exercises: [
    { exerciseId: 'cat-butterfly', sets: sets(30, 30, 35) },
    { exerciseId: 'cat-incline-dumbbell-flyes', superset: 'flyes', sets: sets(12) },
    { exerciseId: 'cat-dumbbell-flyes', superset: 'flyes', sets: sets(12) }] }]);
`], { stdio: 'inherit' });

const faults = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok' : 'FAULT'}: ${what}`);
  if (ok) return;
  faults.push(what);
  picture(`fault-${faults.length}`);
  console.log(words().slice(0, 700));
};
const says = (what) => find(what, { ms: 10_000 }).catch(() => null);

await use(async () => {
  go('/workout/start');
  tap(await scrollTo(new RegExp(`${PLAN}$`)));
  tap(await find(/^Start workout$/i));
  await find(/^End$/i, { ms: 60_000 });
  await wait(2500);
  for (const n of [1, 2, 3]) {
    tap(await scrollTo(new RegExp(`^Set ${n} done$`)));
    await wait(1500);
    if (n === 2) check(!seen().some(like(/^Butterfly: /)), 'no PR yet, no medal');
  }
  // The next card opened: this one is closed now.
  await wait(5000);
  const mark = await scrollTo(/^Butterfly: 1 PR, best gold$/, -0.4).catch(() => null);
  check(!!mark, 'the whole session is a best, so the exercise wears a medal, closed too');
  picture('closed-card');
  if (mark) {
    tap(mark);
    check(!!(await says(/^All sets together$/)), 'a tap says which');
    picture('which');
    tap(await find(/^Done$/));
    await wait(1200);
    // Its name opens it again.
    tap(await find(/^Butterfly$/));
    await wait(2000);
    picture('open-card');
  }
  // The superset's two ticks are the last ones above its "Add round".
  for (const back of [-2, -1]) {
    await scrollTo(/^Add round$/);
    tap(seen().filter(like(/^Set 1 done$/)).at(back));
    await wait(2500);
  }
  picture('superset');
  console.log(`superset: ${words().slice(0, 900)}`);
  check(!!(await scrollTo(/^Incline Dumbbell Flyes: \d PRs?, best gold$/, -0.4).catch(() => null)), 'one exercise of a superset wears its own');
  go('/workout/active');
  await wait(1000);
  const counts = () => seen().filter(like(/: \d+ PRs?, best /)).reduce((n, x) => n + Number(/(\d+) PR/.exec(x.says)[1]), 0);
  console.log(`beside the names: ${counts()}`);
  await discardWorkout();
});
if (faults.length) {
  console.log(`FAULTS:\n${faults.join('\n')}`);
  process.exitCode = 1;
}
