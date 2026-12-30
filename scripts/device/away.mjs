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
/** Sets the phone's clock this far ahead of the real one. */
const clock = (aheadMs) => console.log(`clock ${aheadMs / 60_000} min ahead: ${sh('su', '0', 'cmd', 'alarm', 'set-time', String(Date.now() + aheadMs)).trim()} ${sh('date').trim()}`);
const running = () => {
  try {
    return !!sh('pidof', APP).trim();
  } catch {
    return false;
  }
};
const HOME = like(/^(Start workout|Start another workout|Resume workout|End)$/i);
const FORM = like(/^Create account$/i);
/** Opens the app and watches it for a while: an answer that signs out can take a moment to come. */
const back = async (name, { watch = 25_000, out: expected = false } = {}) => {
  open();
  restarted();
  await find(/^(Create account|Start workout|Start another workout|Resume workout|End)$/i, { ms: 90_000 });
  for (const until = Date.now() + watch; Date.now() < until; await wait(2000)) if (seen().some(FORM)) break;
  picture(name);
  const now = seen();
  const out = now.some(FORM);
  console.log(`${name}: ${out ? 'SIGNED OUT' : 'still signed in'} | sessions on the server: ${sql('select count(*) from auth.sessions')} | ${words().slice(0, 300)}`);
  if (!out && !now.some(HOME)) faults.push(`${name}: neither signed in nor out`);
  if (out !== expected) faults.push(`${name}: ${out ? 'signed out' : 'still signed in'}`);
};
/** The sign-in server, stopped or started. */
const signInServer = (what) => {
  const id = execFileSync('docker', ['ps', '-aq', '--filter', 'name=supabase_auth'], { encoding: 'utf8' }).trim();
  execFileSync('docker', [what, id]);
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
  // It holds a run back until its hour has passed on the phone's own clock, so that hour passes too.
  clock(61 * 60_000);
  // WorkManager's jobs: "JOB @androidx.work.systemjobscheduler@#u0a192/3: …".
  const listed = sh('dumpsys', 'jobscheduler', APP);
  const jobs = [...listed.matchAll(/JOB (?:@([^@\s]+)@|([\w.]+):)?#?u0a\d+\/(\d+)/g)];
  if (!jobs.length) faults.push(`no background run was planned: ${listed.slice(0, 600)}`);
  for (const [, at, name, id] of jobs) console.log(`background job ${id}: ${sh('cmd', 'jobscheduler', 'run', '-f', ...(at ?? name ? ['-n', at ?? name] : []), APP, id).trim()}`);
  // Starting the app from nothing with no screen takes this phone a while.
  for (const until = Date.now() + 90_000; Date.now() < until && sql("select count(*) from auth.refresh_tokens where created_at > now() - interval '2 minutes'") === '0'; ) await wait(3000);
  await wait(5000);
  console.log(`after the background run, in memory: ${running()} | ${logged(/BackgroundTask|TaskService|WM-/).slice(-12).join(' ~ ').slice(0, 1500)}`);
  clock(0);
  const renewed = sql("select count(*) from auth.refresh_tokens where created_at > now() - interval '3 minutes'");
  console.log(`renewals: ${renewed}`);
  if (renewed === '0') faults.push('the background run renewed nothing');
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
  await back('the-server-just-woke', { watch: 90_000 });
  const under = sql('select count(*) from app.workouts where ended_at is null');
  console.log(`workouts under way on the server: ${under}`);
  if (under !== '1') faults.push('the workout begun with no server never reached it');

  // Supabase itself is down when the app comes back.
  await leave({ killed: true });
  await hoursPass();
  signInServer('stop');
  try {
    await back('the-sign-in-server-is-down', { watch: 60_000 });
  } finally {
    signInServer('start');
  }

  // And the one thing that does end it: the session is over on the sign-in server.
  await leave({ killed: true });
  await hoursPass();
  sql('delete from auth.sessions');
  await back('the-session-is-over', { watch: 60_000, out: true });
}).catch((e) => faults.push(e.message));

// After signing in again the phone still has what it had.
await use(async () => {
  await find(/^Resume workout$/i);
  picture('signed-in-again');
}).catch((e) => faults.push(e.message));

if (faults.length) {
  console.log(`FAULTS:\n${faults.join('\n')}`);
  process.exitCode = 1;
}
