// The user data host (ADR 0058) over the fake expo-sqlite, which keeps the native module's rules: one
// cached connection per path unless `useNewConnection`, ATTACH per connection ("database cat is already
// in use" on a second attach), deletes refused while a file is open. These are the lifetimes that broke
// on the phone (smoke test, Dec 22): a remount, a double effect, sign-out and in, another account, an
// open failing partway, and the background task starting with the screens.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeExpoSqlite } from '../../test/fake-expo-sqlite';
import { phoneKit, settle } from '../../test/phone-kit';
import { backgroundRunFor, runStop } from '../features/background/run';
import { AccountDeletedError, endWhenSignedOut } from './userData';
import { FilesLeftOpenError } from './userFiles';

const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000b2';
const fileA = `user-${A}.rel.db`;
const opensOf = (log: string[], file: string) => log.filter((l) => l.startsWith(`open ${file}`)).length;

test('the native rule the app lives by: a second plain open of an open file gets its connection, where attaching the catalogue again fails', () => {
  const files = phoneKit().files;
  const first = files.openSync(fileA, { useNewConnection: false });
  first.execSync(`ATTACH DATABASE '${files.directory}/catalog.db' AS cat`);
  const second = files.openSync(fileA, { useNewConnection: false });
  assert.throws(() => second.execSync(`ATTACH DATABASE '${files.directory}/catalog.db' AS cat`), /database cat is already in use/);
  const own = files.openSync(fileA, { useNewConnection: true });
  own.execSync(`ATTACH DATABASE '${files.directory}/catalog.db' AS cat`);
  assert.throws(() => files.deleteSync(fileA), /currently open/);
});

test('a remount in the same turn keeps the open files; the last lease ending closes them a turn later, engine first', async () => {
  const k = phoneKit();
  const first = k.userData.acquire(A, { name: 'screens' });
  const files = await first.ready;
  first.release();
  const again = k.userData.acquire(A, { name: 'screens' }); // the new screen's effect, same commit
  assert.equal(again.current(), files, 'the same open files, at once');
  await settle();
  assert.equal(k.userData.state(A), 'open');
  again.release();
  await settle();
  assert.equal(k.userData.state(A), 'closed');
  assert.deepEqual(k.files.open(), []);
  assert.equal(opensOf(k.files.log, fileA), 1);
  assert.ok(k.files.log.indexOf('stop engine 0') < k.files.log.indexOf(`close ${fileA}`), 'the engine stops before its file closes');
});

test('a StrictMode double effect while the file opens: one opening, one connection, and nothing left once both end', async () => {
  const k = phoneKit();
  const one = k.userData.acquire(A, { name: 'screens' });
  one.release(); // the first effect's cleanup
  const two = k.userData.acquire(A, { name: 'screens' });
  const files = await two.ready;
  assert.equal(opensOf(k.files.log, fileA), 1);
  assert.equal(two.current(), files);
  two.release();
  await settle();
  assert.deepEqual(k.files.open(), []);
});

test('after a close the next lease opens the file afresh: the closed engine is never handed out again', async () => {
  const k = phoneKit();
  const l1 = k.userData.acquire(A, { name: 'screens' });
  const f1 = await l1.ready;
  l1.release();
  await settle();
  const l2 = k.userData.acquire(A, { name: 'screens' });
  const f2 = await l2.ready;
  assert.notEqual(f2.engine, f1.engine);
  assert.equal(opensOf(k.files.log, fileA), 2);
  l2.release();
  await settle();
});

test('sign-out closes the user’s data at once: holders halted, their leases awaited, engine stopped, files closed; signing in again opens afresh', async () => {
  const k = phoneKit();
  let user: { id: string } | null = { id: A };
  const listeners = new Set<(s: { user: { id: string } | null }, p: { user: { id: string } | null }) => void>();
  const session = { subscribe: (fn: (s: { user: { id: string } | null }, p: { user: { id: string } | null }) => void) => (listeners.add(fn), () => void listeners.delete(fn)) };
  const set = (next: { id: string } | null) => {
    const prev = user;
    user = next;
    listeners.forEach((fn) => fn({ user }, { user: prev }));
  };
  endWhenSignedOut(session, k.userData);
  const halted: string[] = [];
  const screens = k.userData.acquire(A, { name: 'screens', halt: () => void halted.push('screens') });
  const run = k.userData.acquire(A, { name: 'background run', halt: () => void halted.push('background run') });
  await screens.ready;
  set(null);
  await settle();
  assert.deepEqual(halted.sort(), ['background run', 'screens']);
  assert.equal(k.userData.state(A), 'open', 'still open: both leases are held');
  const during = k.userData.acquire(A, { name: 'screens' }); // signs in again before the close
  run.release();
  screens.release();
  await settle();
  assert.equal(k.engines.length, 2, 'the lease taken during the close got a fresh open');
  assert.notEqual((await during.ready).engine, k.engines[0]);
  assert.ok(k.files.log.indexOf('stop engine 0') < k.files.log.lastIndexOf(`close ${fileA}`));
  during.release();
  await settle();
  assert.deepEqual(k.files.open(), []);
});

test('another account signs in: the one before closes, the new one opens; each on its own file', async () => {
  const k = phoneKit();
  const a = k.userData.acquire(A, { name: 'screens', halt: () => a.release() });
  await a.ready;
  const ending = k.userData.end(A);
  const b = k.userData.acquire(B, { name: 'screens' });
  await Promise.all([ending, b.ready]);
  assert.equal(k.userData.state(A), 'closed');
  assert.equal(k.userData.state(B), 'open');
  assert.deepEqual(k.files.open().map((c) => c.path).sort(), [`user-${B}.rel.db`]);
  b.release();
  await settle();
});

test('an open that fails partway closes what it opened and leaves the user failed; the next lease opens from scratch', async () => {
  const k = phoneKit();
  await k.deviceCatalog.ready();
  k.files.failNext(/CREATE TABLE IF NOT EXISTS _meta|CREATE TABLE/, 'disk I/O error (on purpose)');
  const l1 = k.userData.acquire(A, { name: 'screens' });
  await assert.rejects(l1.ready, /disk I\/O error/);
  assert.equal(k.userData.state(A), 'failed');
  assert.deepEqual(k.files.open(), [], 'the connection it had opened, the catalogue attached, is closed');
  assert.ok(k.files.log.includes(`close ${fileA}`));
  const l2 = k.userData.acquire(A, { name: 'screens' });
  const files = await l2.ready;
  assert.ok(files.engine);
  l2.release();
  await settle();
});

test('the background task and the first screens start together: one opening, one connection, one engine', async () => {
  const k = phoneKit();
  const run = k.userData.acquire(A, { name: 'background run' });
  const screens = k.userData.acquire(A, { name: 'screens' });
  const [r, s] = await Promise.all([run.ready, screens.ready]);
  assert.equal(r, s);
  assert.equal(opensOf(k.files.log, fileA), 1);
  run.release();
  await settle();
  assert.equal(k.userData.state(A), 'open', 'the screens still hold it');
  screens.release();
  await settle();
  assert.equal(k.userData.state(A), 'closed');
});

test('a deleted account’s files go once closed, never while open; a launch deletes what is left', async () => {
  const k = phoneKit();
  const l = k.userData.acquire(A, { name: 'screens', halt: () => l.release() });
  await l.ready;
  k.forgotten.add(A);
  await k.userData.deleteForgotten();
  assert.ok(await k.files.exists(fileA), 'open: not deleted');
  await k.userData.end(A);
  assert.ok(k.files.log.indexOf(`close ${fileA}`) < k.files.log.indexOf(`delete ${fileA}`));
  assert.equal(await k.files.exists(`user-${A}.db`), false);
  assert.equal(await k.files.exists(fileA), false);
  assert.equal(k.forgotten.has(A), true, 'marked for good');
  await k.userData.deleteForgotten(); // the next launch: nothing left, nothing fails
});

test('a deleted account is never opened again: a lease that waited on its close is refused, and its files are gone before the close resolves', async () => {
  const k = phoneKit();
  const screens = k.userData.acquire(A, { name: 'screens', halt: () => screens.release() });
  await screens.ready;
  k.forgotten.add(A);
  const ending = k.userData.end(A);
  // A background run that read the user id before the sign-out.
  const late = k.userData.acquire(A, { name: 'background run' });
  await ending;
  await assert.rejects(late.ready, AccountDeletedError);
  assert.equal(await k.files.exists(fileA), false, 'deleted, not opened again');
  assert.equal(opensOf(k.files.log, fileA), 1);
  assert.equal(k.userData.state(A), 'closed');
  await assert.rejects(k.userData.acquire(A, { name: 'screens' }).ready, AccountDeletedError);
  assert.equal(opensOf(k.files.log, fileA), 1);
  await settle();
  assert.deepEqual(k.files.open(), []);
});

test('sign-out does not wait on a background run stuck in a sync: its server call is aborted with the halts', { timeout: 5_000 }, async () => {
  let signal: AbortSignal | null = null;
  // A server that never answers: a connection gone quiet.
  const k = phoneKit({
    transport: {
      register: (_b, o) => {
        signal = o.signal;
        return new Promise(() => {});
      },
    },
  });
  const run = backgroundRunFor(k.userData, A, { syncHealth: async () => {} }, runStop(async () => {}), () => A);
  for (let i = 0; i < 100 && !signal; i++) await settle(1);
  assert.ok(signal, 'the run waits on the server');
  await k.userData.end(A);
  await run;
  assert.equal((signal as AbortSignal).aborted, true, 'the call was aborted, not left running');
  assert.equal(k.userData.state(A), 'closed');
  assert.deepEqual(k.files.open(), []);
});

test('an engine stop that fails still closes the files: the end says why, and the next lease opens one connection afresh', async () => {
  const k = phoneKit();
  const l = k.userData.acquire(A, { name: 'screens', halt: () => l.release() });
  await l.ready;
  const broken = new Error('the stop failed (on purpose)');
  k.failNextStop(broken);
  await assert.rejects(k.userData.end(A), broken);
  assert.deepEqual(k.files.open(), [], 'every connection closed');
  assert.equal(k.userData.state(A), 'closed');
  const again = k.userData.acquire(A, { name: 'screens' });
  await again.ready;
  assert.equal(k.files.open().filter((c) => c.path === fileA).length, 1);
  again.release();
  await settle();
});

test('a file that does not close leaves the data stuck, never closed: no second connection to it, and its leases get the error', async () => {
  const k = phoneKit();
  const l = k.userData.acquire(A, { name: 'screens', halt: () => l.release() });
  await l.ready;
  k.files.failNextClose(fileA);
  await assert.rejects(k.userData.end(A), FilesLeftOpenError);
  assert.equal(k.userData.state(A), 'stuck');
  assert.deepEqual(k.userData.users(), new Set([A]), 'not closed');
  assert.equal(k.files.open().filter((c) => c.path === fileA).length, 1, 'the connection the close left');
  await assert.rejects(k.userData.acquire(A, { name: 'screens' }).ready, FilesLeftOpenError);
  await assert.rejects(k.userData.end(A), FilesLeftOpenError);
  assert.equal(opensOf(k.files.log, fileA), 1, 'never opened a second time');
  k.files.destroy(); // a reload
});

test('an open whose cleanup leaves a file open is stuck, not failed: Try again does not open a second connection', async () => {
  const k = phoneKit();
  await k.deviceCatalog.ready();
  k.files.failNext(/CREATE TABLE/, 'disk I/O error (on purpose)');
  k.files.failNextClose(fileA);
  const l1 = k.userData.acquire(A, { name: 'screens' });
  await assert.rejects(l1.ready, FilesLeftOpenError);
  assert.equal(k.userData.state(A), 'stuck');
  await assert.rejects(k.userData.acquire(A, { name: 'screens' }).ready, FilesLeftOpenError);
  assert.equal(opensOf(k.files.log, fileA), 1);
  k.files.destroy();
});

test('the fake refuses a delete while another connection has the file open', () => {
  const files = fakeExpoSqlite(phoneKit().files.directory);
  files.openSync('x.db', { useNewConnection: true });
  assert.throws(() => files.deleteSync('x.db'), /currently open/);
});
