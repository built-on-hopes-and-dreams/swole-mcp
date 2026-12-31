/**
 * A friend's post (ADR 0108): a tap on the cheer button cheers and a hold says who did without cheering, the comment button opens the post
 * to write with the box above the keyboard, a comment is sent and deleted, and the post's page has no button that opens it again.
 *   node --conditions=@swole/source --import tsx scripts/device/post.mjs <folder for the pictures>
 */
import { LIFTER } from './lifter.mjs';
import { member, newMember } from './member.mjs';
import { find, go, H, like, picture, scrollTo, seen, sh, tap, use, wait, words } from './phone.mjs';

const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const lifter = await member(LIFTER, 'token?grant_type=password');
const someone = async (username, name) => {
  const m = await newMember({ email: `${username}@swole.test`, password: 'Friend-check-1', username, name });
  await lifter.api('POST', '/v1/social/requests', { username });
  const { incoming } = await m.api('GET', '/v1/social/requests');
  await m.api('POST', `/v1/social/requests/${incoming[0].id}/accept`);
  return m;
};
const zoe = await someone('zoeposts', 'Zoe Alexandra Montgomery-Fairweather');
const sam = await someone('samcheers', 'Sam Ito');
const sets = (...loads) => loads.map((load) => ({ values: { load, reps: 12 } }));
await zoe.push(['log_workout', { name: 'Chest before', startedAt: ago(60), endedAt: ago(59), exercises: [{ exerciseId: 'cat-butterfly', sets: sets(30, 30) }] }]);
await zoe.push(['log_workout', { name: 'Chest day', startedAt: ago(0.6), endedAt: ago(0.1), exercises: [{ exerciseId: 'cat-butterfly', sets: sets(30, 30, 60) }, { exerciseId: 'cat-bench', sets: sets(40, 40) }] }]);

const faults = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok' : 'FAULT'}: ${what}`);
  if (ok) return;
  faults.push(what);
  picture(`fault-${faults.length}`);
  console.log(words().slice(0, 700));
};
const there = (what) => seen().find(like(what));
const hold = (n) => sh('input', 'swipe', ...[n.x, n.y, n.x, n.y, 900].map((v) => String(Math.round(v))));
const says = (what, ms = 15_000) => find(what, { ms }).catch(() => null);

/** The button of that post, not of another one on the screen: the first under its title. */
const ofIt = async (what) => {
  const { y0 } = await scrollTo(/^Chest day$/, 0.3, 0.6);
  const n = seen().find((x) => like(what)(x) && x.y0 > y0);
  if (!n) throw new Error(`no ${what} under Chest day. On the screen: ${words()}`);
  return n;
};

await use(async () => {
  go('/network');
  await find(/^Search friends$/, { ms: 60_000 });
  await wait(3000);
  // Under what this phone's own person did since.
  await scrollTo(/^Chest day$/, 0.3, 0.6);
  const { items } = await sam.api('GET', '/v1/social/users/zoeposts/items').catch(() => ({ items: [] }));
  const key = items?.find((i) => i.workout.name === 'Chest day')?.key;
  if (key) await sam.api('PUT', `/v1/social/items/${encodeURIComponent(key)}/cheer`).catch((e) => console.log(`Sam could not cheer: ${e.message.slice(0, 200)}`));
  hold(await ofIt(/^Cheer$/));
  const none = await says(/^(No cheers yet|\d+ cheers?)$/, 6000);
  await wait(800);
  picture('held-first');
  check(!there(/^Take back your cheer$/), 'a hold does not cheer');
  if (none && /cheers?$/.test(none.text) && !/^No/.test(none.text)) sh('input', 'keyevent', '4');
  await wait(1500);
  tap(await ofIt(/^Cheer$/));
  const own = await says(/^Take back your cheer$/);
  check(!!own, 'a tap cheers');
  await wait(1500);
  hold(await find(/^Take back your cheer$/));
  check(!!(await says(/^\d+ cheers?$/)), 'a hold says how many');
  check(!!(await says(/^Check Lifter, open profile$/)), 'and who');
  picture('who-cheered');
  sh('input', 'keyevent', '4');
  await wait(1500);
  check(!!there(/^Take back your cheer$/), 'the cheer is still there after the hold');

  // With the phone's own keyboard up, as a user has it: the box stands above it.
  sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1');
  tap(await ofIt(/^Comment(, \d+)?$/));
  const box = await says(/^Add a comment$/);
  // The phone's keyboard takes its time on a slow one.
  const up = () => {
    const at = there(/^Add a comment$/);
    return at && at.focused && at.y1 < H * 0.65 ? at : null;
  };
  for (const until = Date.now() + 15_000; !up() && Date.now() < until; ) await wait(500);
  await wait(800);
  picture('to-write');
  check(!!box && !!up(), 'the comment button opens the post with its box ready to write in');
  sh('input', 'text', 'Strong%sset!');
  await wait(800);
  picture('written');
  tap(await find(/^Send comment$/));
  check(!!(await says(/^Strong set!$/)), 'the comment is there');
  sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '0');
  // The keyboard goes with that setting; a Back here would leave the post.
  await wait(2500);
  picture('comments');
  const bin = await scrollTo(/^Delete comment$/, 0.45, 0.97).catch(() => null);
  check(!!bin, 'a bin on your own comment');
  picture('comments-2');
  check(!there(/^Comment$/), 'nothing on the page opens it again');
  if (bin) {
    tap(bin);
    await find(/^Delete this comment\?$/);
    picture('asks');
    tap(await find(/^Delete$/));
    check(!!(await says(/^No comments yet$/)), 'deleted');
  }
  const mark = await scrollTo(/^Butterfly: 2 PRs, best gold$/, -0.4).catch(() => null);
  check(!!mark, 'medals on the exercise');
  picture('medals');
});
if (faults.length) {
  console.log(`FAULTS:\n${faults.join('\n')}`);
  process.exitCode = 1;
}
