/** Records the phone's screen while `what` happens. `into(name)` is where the film goes; its bytes go to the log too, so it can be watched with nothing but the log. */
import { spawn } from 'node:child_process';
import { read, sh, wait } from './phone.mjs';

export async function film(name, what) {
  const path = `/sdcard/${name}.mp4`;
  const rec = spawn('adb', ['shell', 'screenrecord', '--bit-rate', '6000000', path]);
  await wait(1500);
  try {
    await what();
  } finally {
    sh('pkill', '-2', 'screenrecord');
    await new Promise((r) => (rec.exitCode === null ? rec.on('exit', r) : r()));
    await wait(500);
  }
  const all = read(path).toString('base64');
  sh('rm', path);
  for (let i = 0; i < all.length; i += 60_000) console.log(`film ${name} ${all.slice(i, i + 60_000)}`);
}
