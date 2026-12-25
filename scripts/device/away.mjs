/**
 * Leaving the app for hours and coming back, on a connected emulator (.github/workflows/device.yml): the
 * sign-in must last. The local stack's access tokens live only TOKEN_S (the workflow sets it), and the server's
 * own record of the last renewal is moved back six hours, so a few minutes here is an evening away: every
 * return begins with a token that ran out long ago.
 *   node scripts/device/away.mjs <folder for the pictures>
 * API_START is the command that starts the API, DB_URL the local database.
 */
import { execFileSync, spawn } from 'node:child_process';
import { APP, find, like, logged, open, picture, restarted, seen, sh, tap, use, wait, words } from './phone.mjs';

const TOKEN_S = Number(process.env.TOKEN_S);
const faults = [];
const sql = (q) => execFileSync('psql', [process.env.DB_URL, '-At', '-c', q], { encoding: 'utf8' }).trim();
const hoursPass = async () => {
  await wait((TOKEN_S + 15) * 1000);
  sql(`update auth.refresh_tokens set created_at = created_at - interval '6 hours', updated_at = updated_at - interval '6 hours';
       update auth.sessions set created_at = created_at - interval '6 hours', updated_at = updated_at - interval '6 hours', refreshed_at = refreshed_at - interval '6 hours'`);
};
const leave = async ({ killed }) => {
  sh('input', 'keyevent', '3');
  await wait(3000);
  // As the phone does it when it needs the memory: not a force stop, which would also cancel the background run.
  if (killed) sh('am', 'kill', APP);
  restarted();
  await wait(1000);
  console.log(`left the app; still in memory: ${running()}`);
};
const running = () => {
  try {
    return !!sh('pidof', APP).trim();
  } catch {
    return false;
  }
};
/** Opens the app and watches it for a while: an answer that signs out can take a moment to come. */
const back = async (name, watch = 25_000) => {
  open();
  restarted();
  await find(/^(Create account|Start workout|End)$/i, { ms: 90_000 }).catch(() => {});
  for (const until = Date.now() + watch; Date.now() < until; await wait(2000)) if (seen().some(like(/^Create account$/i))) break;
  picture(name);
  const out = seen().some(like(/^Create account$/i));
  console.log(`${name}: ${out ? 'SIGNED OUT' : 'still signed in'} | sessions on the server: ${sql('select count(*) from auth.sessions')} | ${words().slice(0, 300)}`);
  if (out) faults.push(`${name}: signed out`);
  return !out;
};
const api = async (extra = {}) => {
  try {
    execFileSync('fuser', ['-k', '3000/tcp'], { stdio: 'ignore' });
  } catch {
    // nothing was running there
  }
  await wait(1500);
  if (extra === null) return;
  spawn('bash', [process.env.API_START], { detached: true, stdio: 'ignore', env: { ...process.env, ...extra } }).unref();
  for (let i = 0; i < 60; i++) {
    if (await fetch('http://127.0.0.1:3000/health').then((r) => r.ok, () => false)) return;
    await wait(500);
  }
  throw new Error('the API did not start');
};

await use(async () => {
  picture('home');

  await leave({ killed: false });
  await hoursPass();
  await back('kept-in-memory');

  await leave({ killed: true });
  await hoursPass();
  await back('ended-by-the-phone');

  // The phone's own hourly run comes while the app is closed, renews the sign-in, and ends.
  await leave({ killed: true });
  await hoursPass();
  const jobs = [...sh('dumpsys', 'jobscheduler', APP).matchAll(/JOB #u0a\d+\/(\d+)/g)].map((m) => m[1]);
  console.log(`background jobs: ${jobs.join(', ') || 'none'}`);
  for (const id of new Set(jobs)) console.log(sh('cmd', 'jobscheduler', 'run', '-f', APP, id).trim());
  await wait(20_000);
  console.log(`after the background run, in memory: ${running()} | ${logged(/BackgroundTask|TaskService|TaskManager/).slice(-12).join(' ~ ').slice(0, 1500)}`);
  console.log(`renewals: ${sql("select count(*) from auth.refresh_tokens where created_at > now() - interval '1 minute'")}`);
  await hoursPass();
  await back('after-a-background-run');

  // Something is written while the server can't be reached; then the server wakes, and can't check sign-ins yet.
  await api(null);
  tap(await find(/^Start workout$/i));
  await wait(2500);
  const blank = seen().find(like(/Empty workout/i));
  if (blank) tap(blank);
  await find(/^End$/i);
  await wait(1500);
  picture('a-workout-begun-with-no-server');
  await leave({ killed: true });
  await hoursPass();
  await api({ NODE_OPTIONS: `--import ${process.cwd()}/scripts/device/no-keys.mjs`, NO_KEYS_MS: '60000' });
  const kept = await back('the-server-just-woke', 40_000);
  console.log(`workouts under way on the server: ${sql('select count(*) from app.workouts where ended_at is null')}`);
  if (!kept) process.exitCode = 1;
}).catch((e) => faults.push(e.message));

// Signed out or not, what was written must be there: signs in again when it has to.
await wait(45_000);
await use(async () => {
  await wait(20_000);
  picture('signed-in-again');
  const under = sql('select count(*) from app.workouts where ended_at is null');
  console.log(`after signing in again | workouts under way on the server: ${under} | ${words().slice(0, 600)}`);
  if (under !== '1') faults.push('the workout begun with no server never reached it');
}).catch((e) => faults.push(e.message));

if (faults.length) {
  console.log(`FAULTS:\n${faults.join('\n')}`);
  process.exitCode = 1;
}
