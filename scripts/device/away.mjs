/** Opens the app again and again right after a background run, and counts how often it ends by itself. */
import { execFileSync } from 'node:child_process';
import { APP, logged, open, restarted, sh, use, wait } from './phone.mjs';
const pid = () => { try { return sh('pidof', APP).trim(); } catch { return ''; } };
let crashes = 0, runs = 0;
await use(async () => {
  for (let i = 1; i <= 14; i++) {
    sh('input', 'keyevent', '3');
    await wait(3000);
    sh('am', 'kill', APP);
    restarted();
    await wait(1500);
    sh('su', '0', 'cmd', 'alarm', 'set-time', String(Date.now() + i * 61 * 60_000));
    const listed = sh('dumpsys', 'jobscheduler', APP);
    for (const [, at, name, id] of listed.matchAll(/JOB (?:@([^@\s]+)@|([\w.]+):)?#?u0a\d+\/(\d+)/g)) try { sh('cmd', 'jobscheduler', 'run', '-f', ...(at ?? name ? ['-n', at ?? name] : []), APP, id); } catch { /* not that one */ }
    const n = () => logged(/Finished headless task/).length;
    const before = n();
    for (const until = Date.now() + 40_000; Date.now() < until && n() === before; ) await wait(1000);
    await wait(5000);
    const a = pid();
    if (a) runs++;
    open();
    await wait(9000);
    const b = pid();
    const died = a ? a !== b : false;
    if (died) crashes++;
    console.log(`STRESS ${i}: before ${a || 'none'} after ${b || 'none'} ${died ? 'DIED' : 'ok'}`);
    if (!b) open(), await wait(6000);
  }
}).catch((e) => console.log(`STRESS ended: ${e.message.slice(0, 300)}`));
console.log(`STRESS TOTAL: ${crashes} of ${runs}`);
console.log(execFileSync('adb', ['logcat', '-b', 'crash', '-d'], { encoding: 'utf8' }).slice(-12000));
process.exit(0);
