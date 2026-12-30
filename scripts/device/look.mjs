/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 *   node … look.mjs --log <lifter|newcomer|little>: puts what one made-up person has logged on the LOCAL stack: weights
 *   that climb, steps and closed food days; nothing; or one workout, one night and one weigh-in
 */
import { execFileSync } from 'node:child_process';
import { LIFTER, NEWCOMER } from './lifter.mjs';
import { APP, H, W, drag, find, go, picture, scrollTo, seen, sh, tap, use, wait } from './phone.mjs';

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

async function put(what) {
  const { member, newMember } = await import('./member.mjs');
  if (what === 'lifter') await plenty();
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

/** The whole of a page, one screen after another. */
async function whole(name, most = 12) {
  let before = '';
  for (let i = 1; i <= most; i++) {
    picture(`${name}-${i}`);
    drag(W * 0.02, H * 0.8, W * 0.02, H * 0.2, 1200);
    await wait(1100);
    const now = seen().map((n) => `${n.text}${n.says}${n.y0}`).join();
    if (now === before) break;
    before = now;
  }
}
const page = async (name, path, what, most) => {
  go(path);
  await find(what, { ms: 60_000 });
  await wait(2500);
  await whole(name, most);
};
const orchid = async () => {
  go('/profile/themes');
  tap(await find(/^Orchid$/));
  await wait(1500);
};

// The Progress tab and the pages that keep their own trends (ADR 0093): with a lot logged, a little and nothing.
log('lifter');
await use(async () => {
  await orchid();
  go('/progress');
  tap(await find(/^12 weeks$/, { ms: 60_000 }));
  await wait(2500);
  picture('lots-12');
  tap(await find(/^Sets, /));
  await wait(900);
  picture('lots-12-sets');
  tap(await find(/^Volume, /));
  tap(await find(/^4 weeks$/));
  await wait(1500);
  await whole('lots');
  await page('lift', '/progress/lift?id=cat-squat', /^4 weeks$/, 3);
  await page('food', '/diet/trends', /^4 weeks$/, 4);
  await page('sleep', '/sleep/trends', /^4 weeks$/, 3);
  await page('steps', '/diet/steps', /^4 weeks$/, 1);
  await page('body', '/body', /^Weight$/, 4);
  await page('day', '/lifestyle', /^Food$/, 3);
});
sh('pm', 'clear', APP);
log('newcomer');
await use(async () => {
  await orchid();
  await page('none', '/progress', /first finished workout/);
  await page('none-lifestyle', '/lifestyle', /^Weight trend$/, 2);
  await page('none-weight', '/body', /^4 weeks$/, 2);
}, NEWCOMER);
sh('pm', 'clear', APP);
log('little');
await use(async () => {
  await orchid();
  await page('little', '/progress', /^4 weeks$/);
  await page('little-sleep', '/sleep/trends', /^4 weeks$/, 2);
  await page('little-food', '/diet/trends', /^4 weeks$/, 1);
}, NEWCOMER);
