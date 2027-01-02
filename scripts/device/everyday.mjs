/**
 * An ordinary day with the app, on a connected emulator (.github/workflows/device.yml), after update.mjs: the phone
 * holds what an earlier version left and a month of made-up training, food, sleep and body. Each kind of thing is made,
 * looked up on the server, opened again, changed and saved; Back is pressed on every panel; two things are made offline.
 *   node scripts/device/everyday.mjs <folder for the pictures>
 * DB_URL is the local database. ONLY: the names of the parts to run, with commas.
 */
import { execFileSync } from 'node:child_process';
import { LIFTER, PLAN } from './lifter.mjs';
import { APP, H, W, alive, drag, find, go, like, network, open, picture, restarted, scrollTo, seen, sh, tap, type, use, wait, words } from './phone.mjs';

const faults = [];
const done = [];
async function part(name, run) {
  if (process.env.ONLY && !process.env.ONLY.split(',').includes(name)) return;
  try {
    await run();
    alive(name);
    done.push(name);
    console.log(`OK: ${name}`);
  } catch (e) {
    if (/the app (ended|froze)/.test(e.message)) throw e;
    faults.push(`${name}: ${e.message}`);
    console.log(`FAULT in ${name}: ${e.message}`);
    picture('fault');
    // What it left open would be in the next one's way.
    sh('am', 'force-stop', APP);
    restarted();
    open();
    await find(/^Good (morning|afternoon|evening|night)/, { ms: 60_000 }).catch(() => {});
  }
}
const back = () => sh('input', 'keyevent', '4');
const server = (q) => execFileSync('psql', [process.env.DB_URL, '-At', '-c', q], { encoding: 'utf8' }).trim();
const me = server(`select id from auth.users where email = '${LIFTER.email}'`);
/** Waits until the server has it: what the phone shows as saved must also get there. */
async function saved(what, q, want = (v) => v !== '', ms = 60_000) {
  let v = '';
  for (const until = Date.now() + ms; Date.now() < until; ) {
    v = server(q);
    if (want(v)) return v;
    await wait(1500);
  }
  throw new Error(`${what} never reached the server (${v || 'nothing'}). On the screen: ${words()}`);
}
const idOf = (table, name) => `select id from app.${table} where owner_id = '${me}' and name = '${name}' order by seq desc limit 1`;
const nameOf = (table, id) => `select name from app.${table} where owner_id = '${me}' and id = '${id}'`;
/** Types into the box with this name. */
async function write(label, text) {
  await find(label, { kind: 'EditText' });
  await type(seen().filter((n) => n.kind.includes('EditText')).findIndex(like(label)), text);
}
/** Taps it once it stands still: read while its sheet was still on its way up, it would be tapped where something else stands by then. */
const press = async (what, front = async () => find(what)) => {
  let at = await front();
  for (;;) {
    await wait(300);
    const now = await front();
    if (now.x === at.x && now.y === at.y) return tap(now);
    at = now;
  }
};
/** The form's button. The app's keypad lies over the foot of a page: put away first, with its Done. A panel's button comes after the page's behind it. */
/** The same for a word that the page behind a sheet has too, in sight above it: the one drawn last is the sheet's. */
const pressInFront = (what) => press(what, async () => (await find(what), seen().filter(like(what)).filter((n) => n.y1 > n.y0).at(-1)));
const submit = async (what = /^Save$/) => {
  if (seen().some(like(/^Next$/))) {
    // The keypad's own, not a word of the page behind it (a calendar's key says Done too): the last one drawn.
    tap(seen().filter(like(/^Done$/)).filter((n) => n.y1 > n.y0).at(-1));
    await wait(900);
  }
  await find(what);
  // The panel moves down after the keypad: tapped where the button was, it would be the page behind that is tapped, which closes it unsaved.
  const button = () => seen().filter(like(what)).filter((n) => n.y1 > n.y0).at(-1);
  let at = button();
  // Three looks in a row in one place: a slow phone can stand still for a moment before the keyboard has gone.
  for (let i = 0, still = 0; i < 20 && still < 2; i++) {
    const was = at?.y;
    await wait(400);
    at = button();
    still = at?.y === was ? still + 1 : 0;
  }
  tap(at);
};
/** The words are on the screen and not behind its edges. */
async function shows(what, why) {
  const n = await find(what, { ms: 15_000 }).catch(() => null);
  if (!n || n.y0 < H * 0.05 || n.y1 > H * 0.97) throw new Error(`${why}. On the screen: ${words()}`);
}
/** Out of the form it was in: its title is gone from the top (the page behind may have a button with the same words lower down). */
const left = async (title, top = 0.13) => {
  const there = () => seen().some((n) => like(title)(n) && n.y1 < H * top);
  for (const until = Date.now() + 20_000; there(); await wait(800)) if (Date.now() > until) throw new Error(`Save did not leave the form. On the screen: ${words()}`);
};
/** A thing with a name and a page to change it: made, saved, opened again, renamed, saved. */
async function named(table, { make, edit, button = /^Save$/, title = /^Edit / }) {
  const name = `Everyday ${table.replace('_', ' ')}`;
  await make(name);
  const id = await saved(name, idOf(table, name));
  go(edit(id));
  await find(title);
  await write(/^(Name|Template name)$/, `${name} 2`);
  await wait(700);
  await submit(button);
  await saved(`${name}'s new name`, nameOf(table, id), (v) => v === `${name} 2`);
  go(edit(id));
  await find(new RegExp(`^${name} 2$`));
  picture(`${table}-reopened`);
  back();
  await wait(1000);
}

await use(async () => {
  await part('an exercise', () =>
    named('exercises', {
      make: async (name) => {
        go('/exercise/edit');
        await write(/^Name$/, name);
        await submit(/^Save$/);
        await wait(1500);
        picture('exercise-says-what-is-missing');
        await shows(/^Add at least one muscle$/, 'Save does not say what is missing');
        await press(/^Add muscles$/);
        await press(/^Chest$/);
        await press(/^Triceps$/);
        await press(/^Done$/);
        await wait(1200);
        await shows(/^Triceps, percent of the effort/, 'the muscles are not on the form');
        await submit(/^Save$/);
        await left(/^New exercise$/);
      },
      edit: (id) => `/exercise/edit?id=${id}`,
    }),
  );
  await part('a timer', () =>
    named('timer_presets', {
      make: async (name) => {
        go('/workout/timer-edit');
        await submit(/^Save$/);
        await shows(/^Give it a name$/, 'Save does not say what is missing');
        await write(/^Name$/, name);
        await submit(/^Save$/);
        await left(/^New timer$/);
      },
      edit: (id) => `/workout/timer-edit?id=${id}`,
    }),
  );
  await part('a template', async () => {
    const name = 'Everyday templates';
    go('/library/templates');
    await press(/^New template$/);
    await write(/^Template name$/, name);
    await submit(/^Save$/);
    await wait(1200);
    picture('template-says-what-is-missing');
    await press(/^Add exercise$/);
    await press(/^(Barbell Bench Press - Medium Grip|Everyday exercises 2)/);
    await wait(1500);
    await press(/^(Add|Add 1|Done|Add \d+ exercises?)$/).catch(() => {});
    await submit(/^Save$/);
    const id = await saved(name, idOf('templates', name));
    go(`/workout/template/${id}`);
    await press(/^Edit/);
    await write(/^Template name$/, `${name} 2`);
    await submit(/^Save$/);
    await saved(`${name}'s new name`, nameOf('templates', id), (v) => v === `${name} 2`);
    go(`/workout/template/${id}`);
    await find(new RegExp(`^${name} 2$`));
    picture('templates-reopened');
  });
  await part('a routine', () =>
    named('routines', {
      button: /^Save routine$/,
      make: async (name) => {
        go('/routine/edit');
        await submit(/^Save routine$/);
        await wait(1200);
        picture('routine-says-what-is-missing');
        await shows(/^Give it a name$/, 'Save does not say what is missing');
        await write(/^Name$/, name);
        tap(await scrollTo(/^Monday, Rest day$/, 0.25));
        await press(new RegExp(`^${PLAN}, \\d`));
        await find(new RegExp(`^Monday, ${PLAN}$`));
        await wait(1000);
        await submit(/^Save routine$/);
        await left(/^New routine$/);
      },
      edit: (id) => `/routine/edit?id=${id}`,
    }),
  );
  await part('a food', async () => {
    const name = 'Everyday food';
    go('/diet/food');
    await write(/^Name$/, name);
    await submit(/^Save$/);
    await wait(1200);
    picture('food-says-what-is-missing');
    await shows(/^Energy is needed$/, 'Save does not say what is missing');
    await write(/^Energy/, '250');
    await submit(/^Save$/);
    await left(/^New food$/);
    const id = await saved(name, `select f.id from app.foods f join app.food_revisions r on r.food_id = f.id where f.owner_id = '${me}' and r.name = '${name}' limit 1`);
    go(`/diet/food?id=${id}`);
    await find(/^Edit food$/);
    await write(/^Brand$/, 'Kitchen');
    await submit(/^Save$/);
    await saved('its brand', `select count(*) from app.food_revisions where food_id = '${id}' and brand = 'Kitchen'`, (v) => Number(v) > 0);
  });
  for (const [what, table, path, title, search] of [
    ['a saved meal', 'saved_meals', '/diet/meal', /^New saved meal$/, 'dal'],
    ['a daily stack', 'daily_stacks', '/diet/stack', /^New daily stack$/, 'milk'],
  ])
    await part(what, () =>
      named(table, {
        make: async (name) => {
          go(path);
          await write(/^Name$/, name);
          await write(/^Search foods to add$/, search);
          await wait(1500);
          const box = await find(/^Search foods to add$/, { kind: 'EditText' });
          const first = seen().filter((n) => n.kind.includes('Button') && n.y0 > box.y1 && (n.says || n.text)).sort((a, b) => a.y - b.y)[0];
          if (!first) throw new Error(`no food was found. On the screen: ${words()}`);
          tap(first);
          await wait(1200);
          await submit(/^Save$/);
          await left(title);
        },
        edit: (id) => `${path}?id=${id}`,
      }),
    );
  await part('something eaten', async () => {
    go('/diet/quick');
    await write(/^Label$/, 'Everyday samosa');
    await write(/^Energy/, '310');
    await submit(/^Add$/);
    const q = `select id from app.food_entries where owner_id = '${me}' and quick_label = 'Everyday samosa' limit 1`;
    const id = await saved('the entry', q);
    go(`/diet/entry?id=${id}`);
    await write(/^Note$/, 'with chutney');
    await submit(/^Save$/);
    await saved('its note', `select note from app.food_entries where id = '${id}' and owner_id = '${me}'`, (v) => v === 'with chutney');
  });
  await part('a weigh-in', async () => {
    go('/body/weigh');
    await write(/^Weight$/, '81.3');
    await submit(/^Save$/);
    const last = `select id from app.body_measurements where owner_id = '${me}' and round(value::numeric, 1) = 81.3 limit 1`;
    const id = await saved('the weigh-in', last);
    go(`/body/weigh?id=${id}`);
    await write(/^Weight$/, '80.9');
    await submit(/^Save$/);
    await saved('its correction', `select round(value::numeric, 1) from app.body_measurements where owner_id = '${me}' and id = '${id}'`, (v) => v === '80.9');
  });
  await part('body fat', async () => {
    go('/body/fat');
    await write(/^Body fat percent$/, '16.4');
    await submit(/^Save$/);
    await saved('the reading', `select id from app.body_fat_readings where owner_id = '${me}' and round(fraction::numeric, 3) = 0.164`);
  });
  await part('a night', async () => {
    const id = server(`select id from app.sleep_sessions where owner_id = '${me}' order by end_at desc limit 1`);
    go(`/sleep/log?id=${id}`);
    await pressInFront(/^More$/);
    tap(await scrollTo(/^Awakenings$/, 0.3));
    await write(/^Awakenings$/, '4');
    await submit(/^Save$/);
    await saved('its awakenings', `select reported_awakenings from app.sleep_sessions where owner_id = '${me}' and id = '${id}'`, (v) => v === '4');
  });

  await part('a new night and a nap', async () => {
    const today = `select id from app.sleep_sessions where owner_id = '${me}' and is_main order by end_at desc limit 1`;
    const old = server(today);
    go(`/sleep/log?id=${old}`);
    await press(/^Delete$/);
    await saved('the deleted night', `select count(*) from app.sleep_sessions where owner_id = '${me}' and id = '${old}'`, (v) => v === '0');
    go('/sleep/log');
    await pressInFront(/^More$/);
    // Open and left alone, a sheet over a running workout draws its clock and no more.
    await wait(2500);
    sh('dumpsys', 'gfxinfo', APP, 'reset');
    await wait(5000);
    const drawn = Number(sh('dumpsys', 'gfxinfo', APP).match(/Total frames rendered: (\d+)/)[1]);
    if (drawn > 15) throw new Error(`a sheet left alone was drawn ${drawn} times in five seconds`);
    tap(await scrollTo(/^Awakenings$/, 0.3));
    await write(/^Awakenings$/, '3');
    await submit(/^Save$/);
    const id = await saved('the new night', `select id from app.sleep_sessions where owner_id = '${me}' and reported_awakenings = 3 and end_at > now() - interval '2 days' limit 1`);
    go(`/sleep/log?id=${id}`);
    await find(/^Woke up: /);
    picture('new-night-reopened');
    back();
    await left(/^Night$/, 0.3);
  });
  await part('a check-in', async () => {
    const row = `select rested || ' ' || quality from app.sleep_checkins where owner_id = '${me}' order by day desc limit 1`;
    const days = Number(server(`select count(*) from app.sleep_checkins where owner_id = '${me}'`));
    go('/sleep/checkin');
    await press(/^Delete check-in$/);
    await saved('the deleted check-in', `select count(*) from app.sleep_checkins where owner_id = '${me}'`, (v) => Number(v) === days - 1);
    go('/sleep/checkin');
    await submit(/^Save$/);
    await shows(/^Say how rested you feel$/, 'Save does not say what is missing');
    const step = async (label, n) => {
      // The slider says the name of the line over it, and then its value.
      const line = await find(new RegExp(`^${label}, `));
      tap({ x: line.x0 + (line.x1 - line.x0) * (0.05 + 0.9 * ((n - 1) / 4)), y: line.y });
    };
    await step('How rested', 4);
    await wait(700);
    await step('Sleep quality', 2);
    await wait(700);
    picture('check-in');
    await submit(/^Save$/);
    await saved('the check-in', row, (v) => v === '4 2');
    go('/sleep/checkin');
    await press(/^Delete check-in$/).catch(() => {
      throw new Error('the saved check-in did not open again');
    });
    await saved('the check-in deleted again', `select count(*) from app.sleep_checkins where owner_id = '${me}'`, (v) => Number(v) === days - 1);
  });
  await part('tape measurements', async () => {
    go('/body/measure');
    await find(/^Measurements, /);
    await submit(/^Save$/);
    await shows(/^Put in a number first$/, 'Save does not say what is missing');
    await write(/^Waist/, '82.5');
    await wait(500);
    await submit(/^Save 1$/);
    const id = await saved('the waist', `select id from app.body_measurements where owner_id = '${me}' and round(value::numeric, 3) = 0.825 limit 1`);
    await left(/^Measurements, /);
    go(`/body/weigh?id=${id}`);
    await write(/^Waist/, '81.7');
    await submit(/^Save$/);
    await saved('its correction', `select round(value::numeric, 3) from app.body_measurements where owner_id = '${me}' and id = '${id}'`, (v) => v === '0.817');
    await left(/^Waist/, 0.3);
    go('/body');
    // Clear of the page's button, which floats over its foot, above the running workout's bar.
    tap(await scrollTo(/^Waist/, 0.3, 0.72));
    await find(/^Waist.*\(cm\)$/);
    picture('waist-reopened');
    back();
  });
  await part('targets', async () => {
    go('/diet/targets');
    await press(/^Edit$/);
    await wait(1200);
    const box = await scrollTo(/^Training day Energy/, 0.3);
    tap(box);
    await wait(900);
    await type(seen().filter((n) => n.kind.includes('EditText')).findIndex(like(/^Training day Energy/)), '2800');
    await press(/^Done$/);
    await wait(900);
    tap(await scrollTo(/^Save targets$/, 0.5));
    await saved('the targets', `select count(*) from app.nutrition_plans p where p.owner_id = '${me}' and p.created_at > now() - interval '10 minutes'`, (v) => Number(v) > 0);
    await find(/^Edit$/);
    // It stands above the button that Save was tapped at.
    for (let i = 0; i < 4; i++) drag(W * 0.06, H * 0.3, W * 0.06, H * 0.8, 250);
    await wait(1200);
    await shows(/^Training day: 2,?800 kcal/, 'the new targets are not shown');
    picture('targets-saved');
  });
  await part('a progression', async () => {
    const step = `select load_step_kg from app.exercise_progressions where owner_id = '${me}' and exercise_id = 'cat-bench'`;
    for (const kg of ['5', '1.25']) {
      go('/exercise/progression?id=cat-bench');
      await find(/^Next session$/i);
      await write(/^Load increment$/, kg);
      await submit(/^Save$/);
      await saved('the progression', step, (v) => Number(v) === Number(kg));
      await left(/^Progression$/);
    }
    go('/exercise/progression?id=cat-bench');
    await find(/^1\.25$/);
    picture('progression-reopened');
    back();
    await left(/^Progression$/);
  });
  await part('friends', async () => {
    execFileSync('node', ['--conditions=@swole/source', '--import', 'tsx', 'scripts/device/friends.mjs'], { stdio: 'inherit' });
    const idOfUser = (u) => server(`select owner_id from app.profiles where username = '${u}'`);
    const friends = (u) => `select count(*) from app.friendships where user_a = least('${me}'::uuid, '${idOfUser(u)}'::uuid) and user_b = greatest('${me}'::uuid, '${idOfUser(u)}'::uuid)`;
    // Told to the server when the app opened: without it no friend's notification finds this phone.
    await saved("this phone, for friends' notifications", `select count(*) from app.devices where owner_id = '${me}' and push_token is not null`, (v) => Number(v) >= 1);
    go('/social/activity');
    await press(/^Accept$/);
    await saved('the accepted request', friends('inesv'), (v) => v === '1');
    go('/social/friends');
    await find(/Ines Vidal/);
    const beside = async (name, label) => {
      const at = await find(name);
      return seen().filter(like(label)).sort((a, b) => Math.abs(a.y - at.y) - Math.abs(b.y - at.y))[0];
    };
    tap(await beside(/^Ines Vidal/, /^Mute$/));
    await saved('the mute', `select count(*) from app.friend_mutes where owner_id = '${me}'`, (v) => v === '1');
    await wait(1500);
    if (seen().some(like(/^That didn't save$/))) throw new Error('muting says it did not save');
    picture('friend-muted');
    tap(await beside(/^Ines Vidal/, /^Unfriend$/));
    await find(/^Unfriend Ines/);
    tap(seen().filter(like(/^Unfriend$/)).sort((a, b) => a.y - b.y).at(-1));
    await saved('the unfriending', friends('inesv'), (v) => v === '0');
    go('/social/u/inesv');
    await press(/^(Add friend|Add)$/);
    await saved('the request sent', `select count(*) from app.friend_requests where from_id = '${me}' and to_id = '${idOfUser('inesv')}' and status = 'pending'`, (v) => v === '1');
    go('/network');
    await find(/Heavy lower/);
    tap(await scrollTo(/^Comment(, \d+)?$/, 0.3));
    await find(/^Post$/);
    await wait(1500);
    // The last thing on the page: it can stand right at the foot, and a running workout's bar floats over it until the page is at its end.
    const end = async () => {
      await scrollTo(/^Add a comment$/, 0.4, 0.97);
      for (let i = 0; i < 2; i++) {
        drag(W * 0.1, H * 0.6, W * 0.1, H * 0.2, 500);
        await wait(700);
      }
    };
    await end();
    await press(/^Add a comment$/);
    await write(/^Add a comment$/, 'Nice work');
    await end();
    await press(/^Send comment$/);
    await saved('the comment', `select count(*) from app.comments where user_id = '${me}' and body = 'Nice work'`, (v) => v === '1');
    picture('comment-posted');
    back();
  });
  await part('a progress photo', async () => {
    try {
      sh('pm', 'grant', APP, 'android.permission.CAMERA');
    } catch (e) {
      console.log(`the camera permission: ${e.message}`);
    }
    go('/body/photos');
    await press(/^Set up$/);
    await find(/^24\.$/);
    const said = seen().map((n) => n.text).filter(Boolean);
    const all = Array.from({ length: 24 }, (_, i) => said[said.indexOf(`${i + 1}.`) + 1]);
    for (let i = 0; i < 2; i++) {
      tap(await scrollTo(/^Word \d+$/, 0.3));
      const box = seen().filter((n) => n.kind.includes('EditText') && /^Word \d+/.test(n.says || n.text))[i];
      const nth = Number((box.says || box.text).match(/\d+/)[0]);
      await type(seen().filter((n) => n.kind.includes('EditText')).findIndex((n) => (n.says || n.text).startsWith(`Word ${nth}`)), all[nth - 1]);
    }
    await press(/^I’ve saved it$/);
    await press(/^Take photos$/);
    if (seen().some(like(/^Allow camera$/))) await press(/^Allow camera$/);
    await wait(4000);
    // The button waits for the camera, which this phone starts slowly.
    for (let i = 0; i < 8 && !seen().some(like(/^(Saving…|Front ✓)$/)); i++) {
      const button = seen().find(like(/^Take front$/));
      if (button) tap(button);
      await wait(2000);
    }
    await find(/^Front ✓$/, { ms: 60_000 });
    picture('photo-taken');
    back();
    await saved('the photo', `select count(*) from app.body_photos where owner_id = '${me}'`, (v) => v === '1');
    go('/body/photos');
    await press(/^Front photo, /);
    await find(/^Delete$/);
    picture('photo-reopened');
    // Gone at once, and from the server when its Undo has gone.
    await press(/^Delete$/);
    await find(/^No photos yet$/);
    await saved('the deleted photo', `select count(*) from app.body_photos where owner_id = '${me}'`, (v) => v === '0');
  });

  await part('Back on every panel', async () => {
    const entry = server(`select id from app.food_entries where owner_id = '${me}' limit 1`);
    const food = server(`select id from app.foods where owner_id = '${me}' limit 1`);
    for (const [path, what] of [
      ['/exercise/cat-bench', /^Your stats$/],
      ['/diet/quick', /^Label$/],
      [`/diet/entry?id=${entry}`, /^Note$/],
      [`/diet/portion?food=${food}`, /^How much/],
      ['/body/weigh', /^Weight \(/],
      ['/body/fat', /^Body fat \(%\)$/],
      ['/sleep/log', /^Main sleep$/],
      ['/sleep/checkin', /^Save$/],
    ]) {
      go('/library');
      await find(/^See all exercises$/);
      go(path);
      await find(what);
      await wait(800);
      back();
      await wait(1500);
      // The keyboard, when the panel opened with one, takes the first press.
      if (seen().some(like(what))) back();
      await wait(1500);
      await press(/^See all exercises$/);
      await find(/^Search exercises$/, { ms: 20_000 }).catch(() => {
        throw new Error(`after Back on ${path} the page behind does not answer`);
      });
      console.log(`Back on ${path}: the page behind answers`);
    }
  });
  await part('Back on a list open in a form', async () => {
    go('/workout/timer-edit');
    await press(/^Mode: /);
    await wait(1200);
    back();
    await wait(1200);
    await submit(/^Save$/);
    await shows(/^Give it a name$/, 'the form does not answer after its list was closed with Back');
    // Left open, its Save would be found under the panels that follow.
    back();
    await left(/^New timer$/);
  });

  await part('offline and back', async () => {
    // Over a page without a New exercise button of its own, which would pass for the form still open.
    go('/library');
    await wait(1500);
    network(false);
    try {
      go('/exercise/edit');
      await write(/^Name$/, 'Made offline');
      await press(/^Add muscles$/);
      await press(/^Chest$/);
      await press(/^Done$/);
      await wait(1200);
      await submit(/^Save$/);
      await left(/^New exercise$/);
      if (server(idOf('exercises', 'Made offline'))) throw new Error('the phone was not offline: the exercise reached the server');
      // Long enough that the sign-in has to be renewed (TOKEN_S), which fails here: with the network back it is to be renewed soon, not after a minute.
      await wait(70_000);
      go('/body/weigh');
      await write(/^Weight$/, '80.2');
      await submit(/^Save$/);
      await left(/^Weight \(/, 0.3);
      go('/library/exercises');
      await write(/^Search exercises$/, 'Made offline');
      await find(/^Made offline$/);
      picture('made-offline');
    } finally {
      network(true);
    }
    // The emulator takes some seconds to be on its network again, and a renewal waiting between two tries up to 13; then both go together.
    await saved('the exercise made offline', idOf('exercises', 'Made offline'), undefined, 45_000);
    await saved('the weigh-in made offline', `select id from app.body_measurements where owner_id = '${me}' and round(value::numeric, 1) = 80.2 limit 1`, undefined, 10_000);
  });
  console.log(`done: ${done.join(', ')}`);
  if (faults.length) throw new Error(`FAULTS:\n${faults.join('\n')}`);
});
