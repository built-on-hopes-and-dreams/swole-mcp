/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 *   node … look.mjs --log <lifter|uneven|foods|newcomer|little>: puts what one made-up person has logged on the LOCAL stack: weights
 *   that climb, steps and closed food days; real foods on some of them; nothing; or one workout, one night and one weigh-in
 */
import { execFileSync } from 'node:child_process';
import { LIFTER, NEWCOMER } from './lifter.mjs';
import { find, go, pastEdges, picture, sh, tap, use, wait } from './phone.mjs';

const HOUR = 3_600_000;
const ago = (days, hours = 0) => new Date(Date.now() - days * 24 * HOUR + hours * HOUR).toISOString();
const day = (days) => ago(days).slice(0, 10);
const sets = (n, values) => Array.from({ length: n }, () => ({ values }));
const lift = (days, name, exercises) => ['log_workout', { name, startedAt: ago(days, -1), endedAt: ago(days), exercises: exercises.map(([exerciseId, s]) => ({ exerciseId, sets: s })) }];
const agree = async (purpose) => ['give_consent', { purpose, noticeVersion: (await import('@swole/shared')).CONSENT_NOTICES[purpose].version }];

/** A lifter whose weights climb, who counts steps and closes their food days: what the seed leaves out. */
async function plenty() {
  const { member } = await import('./member.mjs');
  const m = await member(LIFTER, 'token?grant_type=password');
  for (let w = 7; w >= 0; w--) {
    await m.push(lift(w * 7 + 1.3, 'Heavy push', [['cat-bench', sets(3, { load: 82.5 + (7 - w) * 1.25, reps: 6 })], ['cat-triceps-pushdown', sets(3, { load: 26, reps: 12 })]]));
    await m.push(lift(w * 7 + 4.3, 'Heavy legs', [['cat-squat', sets(3, { load: 102.5 + (7 - w) * 2.5, reps: 5 })]]));
  }
  const origin = 'com.example.steps';
  await m.push(await agree('health_connect'));
  for (const from of [0, 14]) await m.push(['import_health_records', { platform: 'health_connect', origins: [{ packageName: origin, label: 'Steps' }], records: Array.from({ length: 14 }, (_, i) => i + from).map((d) => ({ kind: 'steps', origin, day: day(d), steps: d ? 7400 + ((d * 1370) % 4200) : 1800 })) }]);
  // A day's completeness is set while it lasts, so the days gone by are closed in the throwaway database itself.
  const mine = "(select owner_id from app.profiles where username = 'checklifter')";
  execFileSync('psql', [process.env.DB_URL, '-v', 'ON_ERROR_STOP=1', '-q', '-c', `do $$ declare me uuid := ${mine}; begin
    perform set_config('swole.change_set', (select id::text from sync.change_sets where owner_id = me and seq is not null order by seq desc limit 1), true);
    insert into app.day_statuses (owner_id, day, kind, complete, utc_offset_min) select me, d::date, 'training', true, 0 from generate_series(current_date - 9, current_date - 1, interval '1 day') d on conflict do nothing;
  end $$`], { stdio: 'inherit' });
}

/** Weights that go up and down, with a sudden jump and a month without a reading: what a line has to follow. */
async function uneven() {
  const { member } = await import('./member.mjs');
  const m = await member(LIFTER, 'token?grant_type=password');
  const bench = [85, 90, 87.5, 87.5, 97.5, 92.5, 95, 90, 100, 97.5];
  const squat = [110, 117.5, 112.5, 125, 125, 105, 120, 130, 122.5, 132.5];
  for (let w = 9; w >= 0; w--) {
    await m.push(lift(w * 7 + 1.3, 'Heavy push', [['cat-bench', sets(3, { load: bench[9 - w], reps: 6 })]]));
    await m.push(lift(w * 7 + 4.3, 'Heavy legs', [['cat-squat', sets(3, { load: squat[9 - w], reps: 5 })]]));
  }
  for (const [d, massKg] of [[89, 84.2], [86, 83.4], [82, 84.6], [78, 82.1], [74, 82.4], [70, 80.2], [66, 80.9]]) await m.push(['log_weight', { massKg, at: ago(d) }]);
  for (const [d, fraction] of [[80, 0.19], [64, 0.178], [50, 0.184], [36, 0.171], [22, 0.176]]) await m.push(['log_body_fat', { fraction, method: 'bia', at: ago(d) }]);
}

/** Real foods of the catalogue on four days, on a vegetarian's pins: nutrients of every group, some of them unknown. */
async function foods() {
  const { member } = await import('./member.mjs');
  const m = await member(LIFTER, 'token?grant_type=password');
  await m.push(['update_lifestyle_settings', { dietType: 'vegetarian', calcBasis: 'male' }]);
  for (const d of [0, 1, 2, 3]) await m.push(['log_food', { at: ago(d, -0.2), items: [{ foodId: 'f-in-roti', amount: 120 }, { foodId: 'f-in-dal-tadka', amount: 250 }] }]);
}

async function put(what) {
  const { member, newMember } = await import('./member.mjs');
  if (what === 'lifter') await plenty();
  else if (what === 'uneven') await uneven();
  else if (what === 'foods') await foods();
  else if (what === 'newcomer') await newMember(NEWCOMER);
  else if (what === 'little') {
    const m = await member(NEWCOMER, 'token?grant_type=password');
    await m.push(await agree('health_data'));
    await m.push(lift(3, 'First day', [['cat-bench', sets(3, { load: 40, reps: 8 })], ['cat-pullups', sets(3, { reps: 5 })]]));
    await m.push(['log_sleep', { startAt: ago(1, -8), endAt: ago(1) }], ['log_weight', { massKg: 69.6, at: ago(2) }]);
  } else throw new Error(`no such person: ${what}`);
}

// What the shared code is needed for runs as the seed does, in a process of its own.
const log = (who) => execFileSync('node', ['--conditions=@swole/source', '--import', 'tsx', 'scripts/device/look.mjs', '--log', who], { stdio: 'inherit' });
if (process.argv[2] === '--log') {
  await put(process.argv[3]);
  process.exit();
}

const orchid = async () => {
  go('/profile/themes');
  tap(await find(/^Orchid$/));
  await wait(1500);
};

// The workout's timer sheet, and the wheels that open on a field, on the user's own width and on a narrow phone with large text.
const SIZES = [
  { name: 'usual', density: '480', text: '1.0' }, // 1080 px across: 360 dp
  { name: 'narrow', density: '540', text: '1.3' }, // 320 dp
];
const cut = [];
const back = async () => {
  sh('input', 'keyevent', '4');
  await wait(1500);
};
// As tall as the user's phone, not the emulator's.
sh('wm', 'size', '1080x2340');
await use(async () => {
  await orchid();
  go('/workout/start');
  tap(await find(/^Empty workout$/));
  await find(/^End$/i, { ms: 60_000 });
  await wait(2500);
  for (const { name, density, text } of SIZES) {
    sh('wm', 'density', density);
    sh('settings', 'put', 'system', 'font_scale', text);
    await wait(4000);
    go('/workout/active');
    await wait(2500);
    tap(await find(/^Start a timer$/));
    for (const mode of ['Countdown', 'Stopwatch', 'My timers']) {
      tap(await find(new RegExp(`^${mode}$`)));
      await wait(1500);
      picture(`${name}-${mode.toLowerCase().replace(' ', '-')}`);
      cut.push(...pastEdges(/^Timer$/).map((w) => `${name}, ${mode}: ${w}`));
    }
    tap(await find(/^Countdown$/));
    await wait(800);
    tap(await find(/^3:00$/));
    await wait(1500);
    picture(`${name}-3-minutes`);
    tap(await find(/^Start$/));
    await wait(2500);
    tap(await find(/^Open timer/));
    await wait(1800);
    picture(`${name}-running`);
    cut.push(...pastEdges(/^Countdown$/).map((w) => `${name}, running: ${w}`));
    tap(await find(/^Stop timer$/));
    await wait(1500);
    // The same wheels on a form's field.
    go('/workout/timer-edit');
    tap(await find(/^Goal: /));
    await wait(1500);
    picture(`${name}-field`);
    await back();
    go('/profile/meal-slots');
    tap(await find(/^Usual time: /));
    await wait(1500);
    picture(`${name}-clock`);
    await back();
  }
});
console.log(cut.length ? `PAST THE EDGES:\n${cut.join('\n')}` : 'nothing past the edges');
