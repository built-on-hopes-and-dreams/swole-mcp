/**
 * What is being settled on a connected emulator (.github/workflows/look.yml): changing this file and pushing runs
 * it in minutes: pictures of screens, or parts of a round alone.
 *   node scripts/device/look.mjs <folder for the pictures>
 * Now: a night logged again and again as the everyday round does it, to see what a Save that saved nothing was.
 */
import { execFileSync } from 'node:child_process';
import { LIFTER } from './lifter.mjs';
import { H, find, go, like, logged, picture, scrollTo, seen, sh, tap, type, use, wait, words } from './phone.mjs';

const server = (q) => execFileSync('psql', [process.env.DB_URL, '-At', '-c', q], { encoding: 'utf8' }).trim();
const me = server(`select id from auth.users where email = '${LIFTER.email}'`);
const latest = `select id from app.sleep_sessions where owner_id = '${me}' and is_main order by end_at desc limit 1`;
const count = () => server(`select count(*) from app.sleep_sessions where owner_id = '${me}' and reported_awakenings = 3 and end_at > now() - interval '2 days'`);
const press = async (what) => tap(await find(what));
const until = async (ok, ms) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(500)) if (ok()) return true;
  return false;
};
const open = () => seen().some((n) => /^Log sleep$/.test(n.text) && n.y1 < H * 0.4);

await use(async () => {
  const end = Date.now() + 22 * 60_000;
  for (let i = 1; Date.now() < end; i++) {
    const old = server(latest);
    go(`/sleep/log?id=${old}`);
    await press(/^Delete$/);
    if (!(await until(() => server(`select count(*) from app.sleep_sessions where id = '${old}'`) === '0', 60_000))) throw new Error('the delete never reached the server');
    go('/sleep/log');
    await press(/^More$/);
    tap(await scrollTo(/^Awakenings$/, 0.3));
    await find(/^Awakenings$/, { kind: 'EditText' });
    await type(seen().filter((n) => n.kind.includes('EditText')).findIndex(like(/^Awakenings$/)), '3');
    if (seen().some(like(/^Next$/))) {
      await press(/^Done$/);
      await wait(900);
    }
    await find(/^Save$/);
    const all = seen().filter(like(/^Save$/)).filter((n) => n.y1 > n.y0);
    const at = all.at(-1);
    const from = Date.now();
    tap(at);
    if (await until(() => !open(), 6000)) {
      const got = await until(() => count() !== '0', 60_000);
      console.log(`${i}: saved, the form left after ${Date.now() - from} ms, on the server: ${got}`);
      if (!got) throw new Error('the form left and nothing reached the server');
      continue;
    }
    console.log(`${i}: THE FORM STAYED. Tapped ${Math.round(at.x)},${Math.round(at.y)} of ${JSON.stringify(all.map((n) => [n.kind, n.x, n.y0, n.y1]))}; Save now at ${JSON.stringify(seen().filter(like(/^Save$/)).map((n) => [n.x, n.y0, n.y1]))}. On the server: ${count()}. On the screen: ${words()}`);
    for (const l of logged(/ReactNativeJS/).slice(-15)) console.log(l);
    picture(`stayed-${i}`);
    await press(/^Save$/);
    console.log(`${i}: pressed once more: ${(await until(() => !open(), 6000)) ? 'the form left' : 'IT STAYED AGAIN'}, on the server: ${await until(() => count() !== '0', 30_000)}`);
    picture(`pressed-again-${i}`);
  }
});
