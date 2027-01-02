/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 *   node … look.mjs --log <lifter|uneven|foods|planner|newcomer|little>: puts what one made-up person has logged on the LOCAL stack: weights
 *   that climb, steps and closed food days; real foods on some of them; a routine with a workout today; nothing; or one workout, one night and one weigh-in
 */
import { execFileSync } from 'node:child_process';
import { LIFTER, NEWCOMER } from './lifter.mjs';
import { H, W, drag, find, go, like, picture, scrollTo, seen, sh, tap, type, use, wait } from './phone.mjs';
import { timerSheet } from './timer-sheet.mjs';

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

/** Three templates and a routine that lays them over the weekdays since three weeks ago, the first one today. */
async function planner() {
  const { member } = await import('./member.mjs');
  const m = await member(LIFTER, 'token?grant_type=password');
  const rows = [['Push', [['cat-bench', { load: 80, reps: 8 }], ['cat-barbell-shoulder-press', { load: 45, reps: 8 }], ['cat-triceps-pushdown', { load: 25, reps: 12 }]]], ['Pull', [['cat-barbell-deadlift', { load: 130, reps: 5 }], ['cat-lat-pulldown', { load: 60, reps: 10 }]]], ['Legs', [['cat-squat', { load: 100, reps: 6 }], ['cat-standing-barbell-calf-raise', { load: 60, reps: 15 }]]]];
  for (const [name, exercises] of rows) await m.push(['create_template', { name, exercises: exercises.map(([exerciseId, values]) => ({ exerciseId, sets: sets(4, values) })) }]);
  await m.push(['set_exercise_preference', { exerciseId: 'cat-bench', progression: { climb: 'reps', from: 8, to: 8, step: 1, loadStepKg: 2.5, missLimit: null, deloadPercent: null, sets: sets(4, {}).map(() => ({ type: 'main' })) } }]);
  const ids = Object.fromEntries(execFileSync('psql', [process.env.DB_URL, '-At', '-F', '|', '-c', 'select name, id from app.templates'], { encoding: 'utf8' }).trim().split('\n').map((l) => l.split('|')));
  const week = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const on = (after) => week[(new Date().getUTCDay() + after) % 7];
  await m.push(['create_routine', { name: 'Push pull legs', timeZone: 'UTC', startDate: day(21), endDate: day(-56), reminder: { time: '07:00' }, schedule: { kind: 'weekly', days: { [on(0)]: ids.Push, [on(1)]: ids.Pull, [on(3)]: ids.Legs, [on(5)]: ids.Push } } }]);
}

/** A day of raises for the hip flexors and a day for the neck. */
async function deep() {
  const { member } = await import('./member.mjs');
  const m = await member(LIFTER, 'token?grant_type=password');
  await m.push(lift(0.4, 'Hips and neck', [['cat-hanging-leg-raise', sets(5, { reps: 15 })], ['cat-knee-hip-raise-on-parallel-bars', sets(5, { reps: 15 })], ['cat-lying-face-up-plate-neck-resistance', sets(6, { load: 10, reps: 20 })], ['cat-lying-face-down-plate-neck-resistance', sets(6, { load: 10, reps: 20 })]]));
}

const YEAR = { email: 'twelve-weeks@swole.test', password: 'Weeks-check-1', username: 'twelveweeks', name: 'Twelve Weeks' };
const WEEK = { email: 'one-week@swole.test', password: 'Week-check-1', username: 'oneweek', name: 'One Week' };
const jitter = (i) => [0, 1, -1, 0.5, -0.5, 1, 0][i % 7];
/** Twelve weeks: pressing and squats climb, curls and pulldowns fall, shoulders stay where they are, calves began last week, leg curls by side. */
async function twelve() {
  const { newMember } = await import('./member.mjs');
  const m = await newMember(YEAR);
  for (let w = 11; w >= 0; w--) {
    const i = 11 - w;
    const j = jitter(i);
    await m.push(lift(w * 7 + 5.3, 'Push', [['cat-barbell-incline-bench-press-medium-grip', sets(3, { load: 50 + i * 1.25 + j, reps: 8 })], ['cat-barbell-shoulder-press', sets(3, { load: 45 + j * 1.25, reps: 8 })], ['cat-triceps-pushdown', sets(3, { load: 24 + i * 0.25 + j, reps: 12 })]]));
    await m.push(lift(w * 7 + 3.3, 'Pull', [['cat-lat-pulldown', sets(3, { load: 66 - i * 0.75 + j, reps: 10 })], ['cat-barbell-curl', sets(3, { load: 34 - i * 0.75 + j / 2, reps: 10 })]]));
    await m.push(lift(w * 7 + 1.3, 'Legs', [['cat-squat', sets(3, { load: 90 + i * 2.5 + j * 2, reps: 5 })], ...(w < 1 ? [['cat-standing-barbell-calf-raise', sets(3, { load: 60, reps: 12 })]] : [])]));
  }
}
async function week() {
  const { newMember } = await import('./member.mjs');
  const m = await newMember(WEEK);
  await m.push(lift(5.3, 'Push', [['cat-barbell-incline-bench-press-medium-grip', sets(3, { load: 50, reps: 8 })], ['cat-barbell-shoulder-press', sets(3, { load: 40, reps: 8 })]]));
  await m.push(lift(3.3, 'Pull', [['cat-lat-pulldown', sets(3, { load: 50, reps: 10 })], ['cat-barbell-curl', sets(3, { load: 25, reps: 10 })]]));
  await m.push(lift(1.3, 'Push', [['cat-barbell-incline-bench-press-medium-grip', sets(3, { load: 52.5, reps: 8 })]]));
}

async function put(what) {
  const { member, newMember } = await import('./member.mjs');
  if (what === 'lifter') await plenty();
  else if (what === 'uneven') await uneven();
  else if (what === 'foods') await foods();
  else if (what === 'planner') await planner();
  else if (what === 'twelve') await twelve();
  else if (what === 'week') await week();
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

const theme = async (name) => {
  go('/profile/themes');
  tap(await scrollTo(new RegExp(`^${name}$`), 0.45, 0.99));
  await wait(1500);
};
const back = async () => {
  sh('input', 'keyevent', '4');
  await wait(1500);
};
const faults = [];
const part = async (name, run) => {
  try {
    await run();
  } catch (e) {
    if (/the app (ended|froze)/.test(e.message)) throw e;
    faults.push(`${name}: ${e.message}`);
  }
};
const shot = async (name, ms = 1200) => {
  await wait(ms);
  picture(name);
};
/** Android draws the app anew at another size. */
const size = async (density, text) => {
  sh('wm', 'density', density);
  sh('settings', 'put', 'system', 'font_scale', text);
  await wait(4000);
};
const home = async () => {
  go('/');
  await wait(2500);
  // Down the margin: a quick pull that begins on a button can press it.
  for (let i = 0; i < 12; i++) drag(W * 0.02, H * 0.3, W * 0.02, H * 0.8, 200);
  await wait(1200);
};

log('twelve');
log('week');
sh('wm', 'size', '1080x2340');
const section = async (name) => {
  go('/progress');
  await wait(2500);
  await scrollTo(/^Strength by muscle/, 0.3, 0.25);
  await shot(name, 6000);
};
await use(async () => {
  await size('450', '1.0');
  await part('one week', async () => {
    await theme('Atlas');
    await section('week');
    const b = seen().find((n) => /^3D body/.test(n.says));
    tap({ ...b, x: (b.x0 + b.x1) / 2 + 30, y: b.y0 + (b.y1 - b.y0) * 0.2 });
    await wait(2500);
    await shot('week-chest');
    drag(W * 0.02, H * 0.7, W * 0.02, H * 0.35, 500);
    await shot('week-chest-why', 2000);
  });
}, WEEK);
sh('pm', 'clear', 'com.swolemcp.app');
await use(async () => {
  await size('450', '1.0');
  const chip = async (name, label) => {
    tap(await scrollTo(label, 0.3, 0.8));
    await shot(name, 2500);
    drag(W * 0.02, H * 0.75, W * 0.02, H * 0.35, 500);
    await shot(`${name}-why`, 2000);
  };
  await part('twelve weeks', async () => {
    await theme('Atlas');
    go('/progress');
    await shot('many-top', 2500);
    await scrollTo(/^Strength by muscle/, 0.3, 0.25);
    await shot('many', 6000);
    tap(await find(/^Turn the body around$/));
    await shot('many-back', 3000);
    await chip('many-biceps', /^Biceps,/);
    await chip('many-chest', /^Chest,/);
    tap(await find(/^Barbell Incline.*workouts/));
    await shot('many-lift', 3000);
    go('/exercise/cat-barbell-curl');
    await wait(2000);
  });
  await part('four weeks', async () => {
    go('/progress');
    await wait(1500);
    for (let k = 0; k < 8; k++) drag(W * 0.02, H * 0.3, W * 0.02, H * 0.85, 200);
    tap(await find(/^4 weeks$/));
    await scrollTo(/^Strength by muscle/, 0.3, 0.25);
    await shot('many-4-weeks', 6000);
    const whole = seen().find(like(/^Whole body$/));
    if (whole) tap(whole);
    await shot('many-4-weeks-whole', 2500);
    go('/progress');
    await wait(1200);
    for (let k = 0; k < 8; k++) drag(W * 0.02, H * 0.3, W * 0.02, H * 0.85, 200);
    tap(await find(/^12 weeks$/));
  });
  for (const name of ['Matcha', 'Ronin', 'Riptide'])
    await part(name, async () => {
      await theme(name);
      await section(`many-${name.toLowerCase()}`);
    });
  await part('large text', async () => {
    await size('540', '1.3');
    await section('many-large');
    await chip('many-large-chest', /^Chest,/);
  });
  console.log(faults.length ? `FAULTS:\n${faults.join('\n')}` : 'no faults');
}, YEAR);
