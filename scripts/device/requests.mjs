/**
 * Two people, one of them on this phone: a friend request shows for the one it is sent to while the app stands open, on whatever page,
 * and at once when the app comes back; one this phone sends reads as sent only when the server has it. Then the phone's own notification
 * is looked for: it goes by Expo and Google, so what they answer is said, and fails nothing here.
 *   node scripts/device/requests.mjs <folder for the pictures>
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LIFTER } from './lifter.mjs';
import { newMember } from './member.mjs';
import { find, go, like, open, picture, reached, seen, sh, tap, use, wait, words } from './phone.mjs';

/** Seconds from the server's answer to the sender until the phone shows it. Reading this phone's screen takes a second or two of them. */
const SOON_S = 15;
const NEW = /^Network, \d+ new$/;
const expect = (ok, why) => {
  if (!ok) throw new Error(`${why}. On the screen: ${words()}`);
};
const until = async (what, seconds) => {
  const began = Date.now();
  for (;;) {
    if (seen().some(like(what))) return Math.round((Date.now() - began) / 1000);
    if (Date.now() - began > seconds * 1000) return null;
    await wait(300);
  }
};
const shows = async (what, name) => {
  const took = await until(what, 150);
  picture(name);
  console.log(`${name}: ${took === null ? 'never' : `after ${took} s`}`);
  expect(took !== null && took <= SOON_S, `${name}: it took ${took === null ? 'more than 150' : took} s to show`);
};
const said = () => readFileSync(join(process.env.RUNNER_TEMP, 'api.log'), 'utf8').split('\n').filter((l) => /^(A push did not|\d+ push|Expo refused)/.test(l));

const friend = (username, name) => newMember({ email: `${username}@swole.test`, password: 'Friend-check-1', username, name });
const asks = (m) => m.api('POST', '/v1/social/requests', { username: LIFTER.username });

const nina = await friend('ninaasks', 'Nina Osei');
const omar = await friend('omarasks', 'Omar Haddad');
const priya = await friend('priyawaits', 'Priya Nair');
await use(async () => {
  go('/');
  // An earlier round may have left the phone in someone else's hands, whom nobody asks here.
  await find(/^Check Lifter$/);
  await wait(4000);
  expect(!seen().some(like(NEW)), 'something waits before anyone asked');
  // The app open on another page than where requests stand.
  await asks(nina);
  await shows(NEW, 'the-count-on-network');
  go('/social/activity');
  await find(/^Nina Osei/);
  // On that page itself, untouched.
  await asks(omar);
  await shows(/^Omar Haddad/, 'a-second-one-on-the-page');

  // Taken back while the app is away: true the moment it is opened.
  sh('input', 'keyevent', '3');
  await wait(3000);
  const { sent } = await omar.api('GET', '/v1/social/requests');
  await omar.api('DELETE', `/v1/social/requests/${sent[0].id}`);
  await wait(3000);
  open();
  for (const end = Date.now() + SOON_S * 1000; ; await wait(300)) {
    const now = seen();
    if (now.some(like(/^Nina Osei/)) && !now.some(like(/^Omar Haddad/))) break;
    expect(Date.now() < end, 'a request taken back still shows after the app came back');
  }

  // From this phone, with the server out of reach, then in reach.
  go('/social/u/priyawaits');
  await find(/^Add friend$/);
  reached(3000, false);
  try {
    tap(await find(/^Add friend$/));
    for (const end = Date.now() + 20_000; Date.now() < end; await wait(300)) expect(!seen().some(like(/^Requested$/)), 'a request the server never had reads as sent');
    await find(/^Add friend$/);
    picture('not-sent');
  } finally {
    // The checks after this one need the server.
    reached(3000, true);
  }
  tap(await find(/^Add friend$/, { ms: 120_000 }));
  let on = false;
  for (const end = Date.now() + 60_000; ; await wait(100)) {
    const now = seen();
    if (now.some(like(/^Requested$/))) break;
    const add = now.some(like(/^Add friend$/));
    expect(!(on && add), 'after "Sending…" the button asks to send it again');
    on ||= now.some(like(/^Sending/));
    expect(Date.now() < end, 'the request never read as sent');
  }
  picture('sent');
  const { incoming } = await priya.api('GET', '/v1/social/requests');
  expect(incoming.length === 1, 'a request that reads as sent is not there for the one it is for');

  // The phone's own notification: with the app away, by Expo and Google.
  const token = await (async () => {
    for (const end = Date.now() + 60_000; Date.now() < end; await wait(2000)) if (said().length) return true;
    return false;
  })();
  const drawer = sh('dumpsys', 'notification', '--noredact');
  const there = /friend request/.test(drawer);
  for (const line of new Set(said())) console.log(`Expo: ${line}`);
  console.log(`::notice::the phone's own notification for a friend request: ${there ? 'arrived' : 'did not arrive'}; Expo ${token ? `answered: ${[...new Set(said())].join('; ')}` : 'has not answered yet'}`);
  sh('cmd', 'statusbar', 'expand-notifications');
  await wait(2500);
  picture('notifications');
  sh('cmd', 'statusbar', 'collapse');
});
