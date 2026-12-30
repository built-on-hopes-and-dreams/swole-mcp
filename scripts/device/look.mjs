/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 *   node … look.mjs --log <lifter|foods|newcomer|little>: puts what one made-up person has logged on the LOCAL stack: weights
 *   that climb, steps and closed food days; real foods on some of them; nothing; or one workout, one night and one weigh-in
 */
import { execFileSync } from 'node:child_process';
import { LIFTER, NEWCOMER } from './lifter.mjs';
import { find, go, picture, scrollTo, seen, sh, tap, use, wait } from './phone.mjs';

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

// Every place that lists nutrients: as each opens, and with its longest group open.
log('lifter');
log('foods');
// As tall as the user's phone, not the emulator's.
sh('wm', 'size', '1080x2340');
await use(async () => {
  await orchid();
  // Pictured once its last nutrient stands there and the page is still.
  const LAST = { Vitamins: /^Choline/, Minerals: /^Iodine/ };
  const opened = async (group, name, page = false) => {
    tap(await find(new RegExp(`^${group}(,|$)`)));
    await (page ? scrollTo(LAST[group], 0.3) : find(LAST[group], { ms: 20_000 }));
    await wait(3000);
    picture(name);
  };
  go('/diet/day');
  tap(await find(/Protein/, { ms: 60_000 }));
  await find(/^Vitamins,/);
  await wait(1500);
  picture('day');
  await opened('Vitamins', 'day-vitamins');
  await opened('Minerals', 'day-minerals');
  // The sheet lies over whatever page opens next.
  sh('input', 'keyevent', '4');
  await wait(1200);
  go('/diet/trends');
  await find(/^4 weeks$/, { ms: 60_000 });
  await scrollTo(/^Vitamins,/, 0.5);
  await wait(1500);
  picture('weeks');
  await opened('Minerals', 'weeks-minerals', true);
  go('/diet/targets');
  tap(await find(/^Edit$/, { ms: 60_000 }));
  await scrollTo(/^Starts$/, 0.3);
  await wait(1200);
  picture('targets');
  await opened('Vitamins', 'targets-vitamins', true);
  go('/diet/food');
  await find(/^New food$/, { ms: 60_000 });
  await wait(1500);
  sh('input', 'keyevent', '111');
  await wait(1000);
  picture('food');
  await scrollTo(/^Other$/, 0.3);
  await wait(800);
  await opened('Vitamins', 'food-vitamins', true);
  go('/diet/quick');
  await find(/^Quick add$/, { ms: 60_000 });
  await wait(1500);
  picture('quick');
  sh('input', 'keyevent', '4');
  await wait(800);
  sh('input', 'keyevent', '4');
  await wait(1200);
  go('/diet/portion?food=f-in-roti');
  tap(await find(/^Report a value$/, { ms: 60_000 }));
  await find(/^Vitamins/);
  await wait(1200);
  picture('report');
  await opened('Vitamins', 'report-vitamins', true);
});
