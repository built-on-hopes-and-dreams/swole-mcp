/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 *   node … look.mjs --log <lifter|uneven|foods|planner|newcomer|little>: puts what one made-up person has logged on the LOCAL stack: weights
 *   that climb, steps and closed food days; real foods on some of them; a routine with a workout today; nothing; or one workout, one night and one weigh-in
 */
import { execFileSync } from 'node:child_process';
import { LIFTER, NEWCOMER } from './lifter.mjs';
import { H, W, drag, find, go, like, picture, scrollTo, seen, sh, tap, use, wait } from './phone.mjs';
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

async function put(what) {
  const { member, newMember } = await import('./member.mjs');
  if (what === 'lifter') await plenty();
  else if (what === 'uneven') await uneven();
  else if (what === 'foods') await foods();
  else if (what === 'planner') await planner();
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

log('planner');
// As tall as the user's phone, not the emulator's, and as wide: 360 dp.
sh('wm', 'size', '1080x2340');
await use(async () => {
  await size('480', '1.0');
  await part('Home', async () => {
    await home();
    await find(/^Start Push$/, { ms: 60_000 });
    await shot('home-top');
    await scrollTo(/^Planned$/, 0.3, 0.7);
    await shot('home-calendar');
    const ahead = seen().find(like(/, workout planned/) );
    const later = seen().filter(like(/no workout, workout planned/)).find((n) => !n.says.startsWith('Today')) ?? ahead;
    tap(later);
    await shot('home-planned-day');
    const logged = seen().filter(like(/[1-9] workouts?,.*food/)).at(-1);
    if (logged) tap(logged);
    await wait(800);
    drag(W * 0.06, H * 0.6, W * 0.06, H * 0.4, 500);
    await shot('home-logged-day');
    await scrollTo(/^Share of the work by region/, 0.3, 0.92);
    await shot('home-radar', 6000);
  });
  await part('the preview', async () => {
    await home();
    tap(await find(/^Start Push$/));
    await find(/^Start workout$/);
    await shot('preview', 2500);
    if (seen().some(like(/^End$/))) faults.push('opening the preview started a workout');
    await back();
    if (!seen().some(like(/^Start Push$/))) faults.push('back from the preview is not Home with nothing started');
  });
  await part('starting', async () => {
    tap(await find(/^Start another workout$/));
    await find(/^Empty workout$/);
    await shot('start-another');
    await back();
  });
  await part('a routine', async () => {
    go('/library/routines');
    tap(await find(/^Push pull legs$/));
    await shot('routine-page', 2500);
    drag(W * 0.06, H * 0.7, W * 0.06, H * 0.35, 500);
    await shot('routine-page-2');
    tap(await scrollTo(/^Edit$/, -0.3));
    await find(/^Repeats/);
    await shot('routine-edit', 2000);
    drag(W * 0.06, H * 0.7, W * 0.06, H * 0.3, 500);
    await shot('routine-edit-2');
    drag(W * 0.06, H * 0.7, W * 0.06, H * 0.3, 500);
    await shot('routine-edit-3');
    await back();
  });
  await part('lists of their own', async () => {
    for (const [name, path] of [['templates', '/library/templates'], ['timers', '/workout/timers'], ['library', '/library']]) {
      go(path);
      await shot(name, 2500);
    }
  });
  await part('themes', async () => {
    go('/profile/themes');
    await find(/^Volt$/);
    await shot('themes');
    drag(W * 0.06, H * 0.7, W * 0.06, H * 0.2, 500);
    await shot('themes-2');
    for (const name of ['Obsidian', 'Atlas']) {
      await theme(name);
      await home();
      await shot(`${name}-home`);
      await scrollTo(/^Planned$/, 0.3, 0.8);
      await shot(`${name}-calendar`);
      await scrollTo(/^Share of the work by region/, 0.3, 0.92);
      await shot(`${name}-body`, 6000);
      go('/progress');
      await shot(`${name}-progress`, 4000);
      go('/lifestyle');
      await shot(`${name}-lifestyle`, 4000);
    }
  });
  await part('a workout', async () => {
    await home();
    tap(await find(/^Start Push$/));
    tap(await find(/^Start workout$/));
    await find(/^End$/, { ms: 60_000 });
    await wait(2500);
    tap(await find(/^Set 1 done$/));
    await shot('Atlas-workout', 2500);
    const cell = seen().find((n) => n.kind.includes('EditText') && /^\d/.test(n.text));
    if (cell) tap(cell);
    await shot('Atlas-keypad', 2000);
    await back();
    await theme('Obsidian');
    go('/workout/active');
    await shot('Obsidian-workout', 3000);
    await theme('Volt');
  });
  await part('the timer', async () => {
    const cut = await timerSheet();
    faults.push(...cut);
  });
  await part('narrow, with large text', async () => {
    await size('540', '1.3');
    await home();
    await shot('narrow-home');
    await scrollTo(/^Planned$/, 0.3, 0.8);
    await shot('narrow-calendar');
    await scrollTo(/^Share of the work by region/, 0.3, 0.95);
    await shot('narrow-radar', 6000);
    go('/library/routines');
    tap(await find(/^Push pull legs$/));
    await shot('narrow-routine', 2500);
    tap(await scrollTo(/^Edit$/, 0.3));
    await find(/^Repeats/);
    await scrollTo(/^Legs, Monday/, 0.3);
    await shot('narrow-week');
  });
  console.log(faults.length ? `FAULTS:\n${faults.join('\n')}` : 'no faults');
  if (faults.length) throw new Error('see FAULTS');
});
