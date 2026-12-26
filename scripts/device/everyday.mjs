/**
 * An ordinary day with the app, on a connected emulator (.github/workflows/device.yml), after update.mjs: the phone
 * holds what an earlier version left and a month of made-up training, food, sleep and body. Each kind of thing is made,
 * looked up on the server, opened again, changed and saved; Back is pressed on every panel; two things are made offline.
 *   node scripts/device/everyday.mjs <folder for the pictures>
 * DB_URL is the local database. ONLY: the name of one part, to run it alone.
 */
import { execFileSync } from 'node:child_process';
import { LIFTER, PLAN } from './lifter.mjs';
import { H, alive, find, go, like, network, picture, scrollTo, seen, sh, tap, type, use, wait, words } from './phone.mjs';

const faults = [];
const done = [];
async function part(name, run) {
  if (process.env.ONLY && process.env.ONLY !== name) return;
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
  }
}
const back = () => sh('input', 'keyevent', '4');
const server = (q) => execFileSync('psql', [process.env.DB_URL, '-At', '-c', q], { encoding: 'utf8' }).trim();
const me = server(`select id from auth.users where email = '${LIFTER.email}'`);
/** Waits until the server has it: what the phone shows as saved must also get there. */
async function saved(what, q, want = (v) => v !== '') {
  let v = '';
  for (const until = Date.now() + 60_000; Date.now() < until; ) {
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
const press = async (what) => tap(await find(what));
/** The form's button. The app's keypad lies over the foot of a page: put away first, with its Done. A panel's button comes after the page's behind it. */
const submit = async (what = /^Save$/) => {
  if (seen().some(like(/^Next$/))) {
    await press(/^Done$/);
    await wait(900);
  }
  await find(what);
  tap(seen().filter(like(what)).filter((n) => n.y1 > n.y0).at(-1));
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
        await shows(/^Pick at least one main muscle$/, 'Save does not say what is missing');
        await shows(/^Chest$/, 'the page did not go to what is missing');
        await press(/^Chest$/);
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
        tap(await scrollTo(/^Monday: /, 0.25));
        await press(new RegExp(`^${PLAN}`));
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
    await press(/^More$/);
    tap(await scrollTo(/^Awakenings$/, 0.3));
    await write(/^Awakenings$/, '4');
    await submit(/^Save$/);
    await saved('its awakenings', `select reported_awakenings from app.sleep_sessions where owner_id = '${me}' and id = '${id}'`, (v) => v === '4');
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
    network(false);
    try {
      go('/exercise/edit');
      await write(/^Name$/, 'Made offline');
      tap(await scrollTo(/^Chest$/, 0.3));
      await submit(/^Save$/);
      await left(/^New exercise$/);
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
    await saved('the exercise made offline', idOf('exercises', 'Made offline'));
    await saved('the weigh-in made offline', `select id from app.body_measurements where owner_id = '${me}' and round(value::numeric, 1) = 80.2 limit 1`);
  });
  console.log(`done: ${done.join(', ')}`);
  if (faults.length) throw new Error(`FAULTS:\n${faults.join('\n')}`);
});
