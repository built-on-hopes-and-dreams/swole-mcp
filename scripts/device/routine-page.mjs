/**
 * The top of a routine's page (ADR 0110): how far it is, with and without an end; Edit and More of one width; and a lift's line in Progress
 * after one workout, two and many (`liftTrend`).
 *   node scripts/device/routine-page.mjs <folder for the pictures>
 */
import { execFileSync } from 'node:child_process';
import { find, go, like, picture, scrollTo, seen, tap, use, wait, words } from './phone.mjs';

const made = execFileSync('node', ['--conditions=@swole/source', '--import', 'tsx', '--input-type=module', '-e', `
  import { execFileSync } from 'node:child_process';
  import { LIFTER } from './scripts/device/lifter.mjs';
  import { member } from './scripts/device/member.mjs';
  const { push } = await member(LIFTER, 'token?grant_type=password');
  const idOf = (table, name) => execFileSync('psql', [process.env.DB_URL, '-Atc', "select id from app." + table + " where name = '" + name + "'"], { encoding: 'utf8' }).trim();
  const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const at = (h) => new Date(Date.now() - h * 36e5).toISOString();
  const set = (load) => [{ values: { load, reps: 8 } }];
  await push(['create_template', { name: 'Routine day', exercises: [{ exerciseId: 'cat-bench', sets: set(60) }] }]);
  const template = idOf('templates', 'Routine day');
  const week = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, template]));
  const plan = { note: 'Test', schedule: { kind: 'weekly', days: week }, missedPolicy: 'skip', timeZone: 'UTC', reminder: null };
  await push(['create_routine', { ...plan, name: 'Open routine', startDate: day(0), endDate: null }]);
  await push(['create_routine', { ...plan, name: 'Twelve weeks', startDate: day(-20), endDate: day(63) }]);
  const [open, whole] = ['Open routine', 'Twelve weeks'].map((name) => idOf('routines', name));
  const lift = (exerciseId, h, load, scheduled) => ['log_workout', { name: 'W', startedAt: at(h + 0.02), endedAt: at(h), ...(scheduled ? { scheduled } : {}), exercises: [{ exerciseId, sets: set(load) }] }];
  await push(lift('cat-incline-db', 0.05, 40), lift('cat-barbell-curl', 30, 30), lift('cat-barbell-curl', 0.1, 32.5));
  for (let i = 0; i < 9; i++) await push(lift('cat-leg-press', 24 * (19 - i * 2), 120 + i * 5 - (i % 3) * 4, i % 4 === 3 ? undefined : { routineId: whole, occurrence: i * 2 }));
  await push(lift('cat-leg-press', 0.2, 170, { routineId: open, occurrence: 0 }));
  console.log(JSON.stringify({ open, whole }));
`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
const ids = JSON.parse(made.trim().split('\n').at(-1));

const faults = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok' : 'FAULT'}: ${what}`);
  if (ok) return;
  faults.push(what);
  console.log(words().slice(0, 700));
};
await use(async () => {
  for (const [name, says] of [['open', /^This week, 1 of \d done$/], ['whole', /^Workouts, \d+ of 84 done$/]]) {
    go(`/routine/${ids[name]}`);
    await find(/^Edit$/, { ms: 60_000 });
    await wait(2500);
    picture(name);
    const now = seen();
    check(now.some(like(says)), `${name}: how far it is`);
    const [edit, more] = [/^Edit$/, /^More$/].map((x) => now.find((n) => like(x)(n) && n.kind.includes('Button')) ?? now.find(like(x)));
    check(Math.abs(edit.x1 - edit.x0 - (more.x1 - more.x0)) <= 2, `${name}: Edit and More are one width (${edit.x1 - edit.x0}, ${more.x1 - more.x0})`);
  }
  go('/progress/lifts');
  await wait(2500);
  for (const lift of ['Barbell Curl', 'Incline Dumbbell Press', 'Leg Press']) {
    tap(await scrollTo(new RegExp(`^${lift}(, |$)`), 0.3, 0.8));
    await wait(700);
  }
  go('/progress');
  await wait(2500);
  await scrollTo(/^Strength$/, 0.45, 0.5);
  await wait(1500);
  picture('strength');
});
if (faults.length) {
  console.log(`FAULTS:\n${faults.join('\n')}`);
  process.exitCode = 1;
}
