/**
 * An update from an earlier version with no connection at all, on a connected emulator (.github/workflows/device.yml):
 * the app starts on the file that version left on the phone (apps/mobile/test/fixtures, made by its own code, the
 * lifter's id put in), and must open on what was in it. Back online, what was never sent reaches the server.
 *   node scripts/device/update.mjs <folder for the pictures>
 * DB_URL is the local database, FROM the build updated from (11 when left out).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LIFTER } from './lifter.mjs';
import { APP, find, go, like, network, open, picture, push, restarted, seen, sh, since, use, wait, words } from './phone.mjs';

const FROM = process.env.FROM || '11';
const faults = [];
const server = (q) => execFileSync('psql', [process.env.DB_URL, '-At', '-c', q], { encoding: 'utf8' }).trim();
const root = (command) => sh('su', '0', 'sh', '-c', `'${command}'`);

await use(async () => {
  const id = server(`select id from auth.users where email = '${LIFTER.email}'`);
  const file = join(process.env.RUNNER_TEMP, `build-${FROM}.db`);
  rmSync(file, { force: true });
  const db = new DatabaseSync(file);
  for (const s of JSON.parse(readFileSync(`apps/mobile/test/fixtures/phone-build-${FROM}.json`, 'utf8'))) db.exec(s.replaceAll('00000000-0000-4000-8000-0000000000b1', id));
  // This server never heard from that phone: its changes are its first. And the file says it had the server's changes
  // up to 57, which were another server's: it asks for all of this one's, as after an update that carried rows over.
  db.exec(`UPDATE _meta SET value = NULL WHERE key = 'registered'; INSERT OR REPLACE INTO _meta (key, value) VALUES ('carried', '1')`);
  const first = db.prepare('SELECT min(id) AS n FROM _pending').get().n - 1;
  db.exec(`UPDATE _pending SET id = id - ${first}; UPDATE _pending_writes SET mutation_id = mutation_id - ${first}; UPDATE _meta SET value = value - ${first} WHERE key = 'mutation_id'`);
  db.close();

  sh('am', 'force-stop', APP);
  restarted();
  const there = `/data/data/${APP}/files/SQLite/user-${id}.rel.db`;
  push(file, '/data/local/tmp/build-from.db');
  const [owner] = root(`stat -c %U ${there}`).trim().split('\n');
  root(`rm -f ${there}-wal ${there}-shm; cp /data/local/tmp/build-from.db ${there}; chown ${owner}:${owner} ${there}; restorecon ${there}`);

  network(false);
  try {
    const began = since();
    open();
    restarted();
    await find(/^Resume workout$/i, { ms: 90_000 });
    console.log(`opened with no connection ${since() - began} s after the update from build ${FROM}`);
    picture('opened-after-an-update-offline');
    if (seen().some(like(/reach Swole|offline\.|answering|Getting your data/i))) faults.push(`a wall after the update: ${words()}`);
    go('/profile');
    await find(/since \d{4}/, { ms: 60_000 });
    picture('profile-after-an-update-offline');
  } finally {
    network(true);
  }
  const arrived = () => server(`select count(*) from app.workouts where owner_id = '${id}' and name = 'Still going'`);
  for (const until = Date.now() + 120_000; Date.now() < until && arrived() !== '1'; ) await wait(3000);
  if (arrived() !== '1') faults.push('what the old version could not send never reached the server');
  go('/');
  await find(/^Resume workout$/i, { ms: 60_000 });
  // And what the server had comes to the phone.
  await find(new RegExp(LIFTER.name), { ms: 60_000 });
  picture('back-online');
}).catch((e) => faults.push(e.message));

if (faults.length) {
  console.log(`FAULTS:\n${faults.join('\n')}`);
  process.exitCode = 1;
}
