/**
 * Uses the installed app on a connected emulator the way a person would, and keeps a picture of every
 * step (.github/workflows/device.yml): signs in as the made-up lifter, reads Home, turns and taps the 3D
 * body, opens and leaves it many times, and fails if the app ends, freezes or never shows a body.
 *   node scripts/device/drive.mjs <folder for the pictures>
 */
import { H, W, alive, density, drag, find, go, like, memory, open, picture, scrollTo, seen, sh, since, sized, tap, use, wait, words } from './phone.mjs';

const BODY = /^3D body[.,]/;
const FAILED = /3D body (couldn't start|is off)/;

await use(async () => {
  await find(/^Last 14 days$/, { ms: 60_000 });
  picture('home-7-days');
  tap(await find(/^Last 14 days$/));
  await wait(700);
  picture('home-14-days');
  tap(await find(/^Last 30 days$/));
  await wait(700);
  picture('home-30-days');
  tap(await find(/^Last 7 days$/));

  const body = await scrollTo(BODY, 0.35);
  await wait(3000);
  picture('body');
  if (seen().some(like(FAILED))) throw new Error('the 3D body did not start');
  const at = (fx, fy) => ({ x: body.x0 + (body.x1 - body.x0) * fx, y: body.y0 + (body.y1 - body.y0) * fy });
  drag(at(0.3, 0.5).x, at(0.3, 0.5).y, at(0.8, 0.5).x, at(0.8, 0.5).y, 400);
  await wait(1500);
  picture('body-turned');
  // A drag upwards that starts on the body moves the page.
  const before = (await find(BODY)).y0;
  drag(at(0.5, 0.6).x, at(0.5, 0.6).y, at(0.5, 0.3).x, at(0.5, 0.3).y, 400);
  await wait(900);
  const after = seen().find(like(BODY))?.y0 ?? -1;
  if (after >= before - 20) throw new Error(`a drag up on the body did not scroll the page (${before} to ${after})`);
  drag(at(0.5, 0.3).x, at(0.5, 0.3).y, at(0.5, 0.6).x, at(0.5, 0.6).y, 400);
  await wait(900);
  // The tabs come back on a way up, over the foot of the page: a button there is brought clear of them first.
  tap(await scrollTo(/^Turn the body around$/, 0.2));
  await wait(1500);
  picture('body-other-side');
  const b2 = await find(BODY);
  const p = (fx, fy) => ({ x: b2.x0 + (b2.x1 - b2.x0) * fx, y: b2.y0 + (b2.y1 - b2.y0) * fy });
  for (const [i, name] of ['tap-group', 'tap-muscle', 'tap-behind', 'tap-further-behind'].entries()) {
    tap(i ? p(0.5, 0.5) : p(0.46, 0.25));
    await wait(5000); // this emulator draws a few frames a second, so the glide takes a while
    picture(name);
  }
  if (!seen().some(like(/ chosen\.$/))) throw new Error('taps on the body chose nothing');
  tap(p(0.02, 0.02));
  await wait(1200);
  await scrollTo(/^Share of the work by region/, 0.3);
  await wait(500);
  picture('radar');
  // The tabs come back on the way up.
  drag(W * 0.03, H * 0.4, W * 0.03, H * 0.6, 600);
  await wait(1000);

  // In and out, again and again: other tabs, away from the app and back.
  const start = memory();
  console.log(`before the rounds: ${since()} s, ${start.toFixed(0)} MB`);
  for (let i = 0; i < 15; i++) {
    tap(await find(/^(Library|Library tab)/));
    await wait(700);
    if (!i) console.log(`left the body: ${since()} s`);
    tap(await find(/^(Dashboard|Dashboard tab)/));
    await wait(900);
    alive(`changing tabs, round ${i + 1}`);
    console.log(`tabs ${i + 1}: ${since()} s, ${memory().toFixed(0)} MB`);
  }
  // The same without a body, to tell what the tabs hold from what the body holds.
  const tabs = memory();
  for (let i = 0; i < 10; i++) {
    tap(await find(/^(Library|Library tab)/));
    await wait(700);
    tap(await find(/^(Progress|Progress tab)/));
    await wait(900);
  }
  console.log(`memory: ${tabs.toFixed(0)} MB, then ${memory().toFixed(0)} MB after 10 rounds of tabs with no body`);
  tap(await find(/^(Dashboard|Dashboard tab)/));
  await wait(900);
  for (let i = 0; i < 8; i++) {
    sh('input', 'keyevent', '3');
    await wait(900);
    open();
    await wait(1200);
    alive(`leaving the app and coming back, round ${i + 1}`);
    console.log(`away ${i + 1}: ${since()} s, ${memory().toFixed(0)} MB`);
  }
  await scrollTo(/^Share of the work by region/, 0.3);
  drag(W * 0.1, H * 0.4, W * 0.1, H * 0.75, 500);
  await wait(3500);
  picture('body-after-coming-back');
  if (seen().some(like(FAILED))) throw new Error('the 3D body did not come back');
  const end = memory();
  console.log(`memory: ${start.toFixed(0)} MB before 23 rounds, ${end.toFixed(0)} MB after`);
  if (start && end > start + 150) throw new Error('memory kept growing');

  // The box with two pages, on a finished workout.
  go('/exercise/cat-bench');
  const dots = await find(/Show Body$/, { ms: 30_000 });
  picture('exercise-muscles');
  tap(dots);
  await wait(3500);
  picture('exercise-body');
  if (seen().some(like(FAILED))) throw new Error("the exercise's 3D body did not start");
  sh('input', 'keyevent', '4');
  await wait(1500);
  alive('after closing the exercise');

  // The rest of the app, once over. Every screen is looked at before a fault ends the run.
  const faults = [];
  const show = async (name, path, ms = 2500) => {
    go(path);
    await wait(ms);
    alive(`opening ${path}`);
    picture(name);
    const said = words();
    if (!said) faults.push(`${path} is blank, or something on it never stops moving`);
    if (/something went wrong|couldn.t open/i.test(said)) faults.push(`${path} shows an error: ${said.slice(0, 300)}`);
  };
  // `input swipe` waits for the app after every point, so a quick one here is a finger down and a finger up with
  // nothing between: a real finger always leaves a trail. These take long enough to have one.
  const SWIPE_MS = 700;
  for (const slant of [0, 0.01, 0.03, 0.06]) {
    await show(`exercise-slant-${slant}`, '/exercise/cat-bench');
    drag(W * 0.85, H * 0.78, W * 0.2, H * (0.78 + slant), SWIPE_MS);
    await wait(1500);
    picture('exercise-swiped');
    if (!seen().some(like(/^Estimated 1-rep max/))) faults.push(`a sideways swipe on an exercise, slanting by ${slant}, did not change its page`);
    sh('input', 'keyevent', '4');
    await wait(1500);
  }
  await show('home', '/');
  drag(W * 0.85, H * 0.72, W * 0.2, H * 0.73, SWIPE_MS);
  await wait(1500);
  picture('home-after-a-sideways-swipe');
  if (!seen().some(like(/^(Last 14 days|Muscles trained.*)$/i))) faults.push('a sideways swipe on Home left it');
  await show('library', '/library');
  // With larger text it is longer than the phone.
  await sized(density(), '1.5');
  const cards = words();
  drag(W * 0.35, H * 0.6, W * 0.35, H * 0.25, 400);
  await wait(1200);
  picture('library-scrolled-from-a-card');
  if (words() === cards) faults.push('Library did not scroll from a card');
  await sized(density(), '1.0');
  await show('progress', '/progress');
  // Their squats stay at one weight: a muscle chosen by name says so, and by which lift.
  tap(await scrollTo(/^Quads, No clear change$/, 0.3, 0.8));
  await scrollTo(/^Barbell Squat, .*workouts/, 0.3, 0.8);
  await wait(1000);
  picture('strength-by-muscle');
  await show('lift', '/progress/lift?id=cat-bench');
  await show('food-trends', '/diet/trends');
  await show('sleep-trends', '/sleep/trends');
  await show('steps', '/diet/steps');
  await show('weight', '/body');
  await show('lifestyle', '/lifestyle');
  await show('network', '/network');
  await show('sleep-log', '/sleep/log');
  // Their own profile as others see it: each PR by name with its own figure, none cut off.
  await show('profile', '/social/u/checklifter', 4000);
  await find(/^PRs$/);
  // The tab: the word also stands above it, in what each audience sees, and under it, on a workout.
  const row = await find(/^Activity$/);
  tap(seen().find((n) => like(/^PRs$/)(n) && Math.abs(n.y - row.y) < 20));
  await find(/, Heaviest \d/);
  await wait(1000);
  picture('profile-prs');
  for (const name of ['e1RM', 'Heaviest', 'Session volume', 'Set volume']) if (!seen().some(like(new RegExp(`, ${name} \\d`)))) faults.push(`a PR row does not say its ${name}`);
  await show('attributions', '/profile/attributions');
  await show('start-a-workout', '/workout/start');
  console.log(`start: ${words()}`);
  sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1');
  await show('weigh-in', '/body/weigh');
  const box = seen().find((n) => n.kind.includes('EditText'));
  if (box) {
    tap(box);
    await wait(2500);
    picture('weigh-in-with-the-keyboard');
  }
  console.log(`weigh-in: ${words()}`);
  alive('at the end');
  if (faults.length) throw new Error(faults.join('\n'));
});
