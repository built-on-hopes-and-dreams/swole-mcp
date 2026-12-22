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
import { AccountDeletedError, deleteDeletedAtLaunch, followSignedInUser } from './userData';
import { FilesLeftOpenError } from './userFiles';

const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000b2';
const fileA = `user-${A}.rel.db`;
const opensOf = (log: string[], file: string) => log.filter((l) => l.startsWith(`open ${file}`)).length;

type SessionState = { user: { id: string } | null };
/** The session store as the host follows it (auth/session.ts's zustand store): `set` signs in or out. */
function fakeSession(first: string | null) {
  let user: { id: string } | null = first ? { id: first } : null;
  const listeners = new Set<(s: SessionState, p: SessionState) => void>();
  return {
    subscribe: (fn: (s: SessionState, p: SessionState) => void) => (listeners.add(fn), () => void listeners.delete(fn)),
    set: (id: string | null) => {
      const prev = user;
      user = id ? { id } : null;
      listeners.forEach((fn) => fn({ user }, { user: prev }));
    },
  };
}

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
  const session = fakeSession(A);
  followSignedInUser(session, k.userData);
  const halted: string[] = [];
  const screens = k.userData.acquire(A, { name: 'screens', halt: () => void halted.push('screens') });
  const run = k.userData.acquire(A, { name: 'background run', halt: () => void halted.push('background run') });
  await screens.ready;
  session.set(null);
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
  k.forget(A);
  await k.userData.deleteForgotten();
  assert.ok(await k.files.exists(fileA), 'open: not deleted');
  await k.userData.end(A);
  assert.ok(k.files.log.indexOf(`close ${fileA}`) < k.files.log.indexOf(`delete ${fileA}`));
  assert.equal(await k.files.exists(`user-${A}.db`), false);
  assert.equal(await k.files.exists(fileA), false);
  assert.equal(k.marked(A), true, 'still marked: a lease from before may come');
  await k.userData.deleteForgotten(); // the next launch: nothing left, nothing fails
  assert.equal(k.marked(A), false, 'the next launch ends the mark: its files are gone');
});

test('a deleted account is never opened again: a lease that waited on its close is refused, and its files are gone before the close resolves', async () => {
  const k = phoneKit();
  const screens = k.userData.acquire(A, { name: 'screens', halt: () => screens.release() });
  await screens.ready;
  k.forget(A);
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

/** What the app does on a 401 `account_deleted` (api/request.ts): mark the account, then sign out. */
function accountGone(k: ReturnType<typeof phoneKit>, session: ReturnType<typeof fakeSession>, userId: string) {
  k.forget(userId);
  session.set(null);
}

test('a 401 account_deleted, then the same account signs in again: its old files are deleted and it opens a new, empty mirror', async () => {
  const k = phoneKit();
  const session = fakeSession(A);
  followSignedInUser(session, k.userData);
  const screens = k.userData.acquire(A, { name: 'screens', halt: () => screens.release() });
  const old = await screens.ready;
  await old.engine.run('start_workout', { name: 'before the cutover' });
  accountGone(k, session, A); // the server had no account rows for a valid sign-in (a cutover)
  await settle();
  assert.equal(k.userData.state(A), 'closed');
  assert.equal(await k.files.exists(fileA), false, 'the old mirror is gone');
  session.set(A); // signs in again: the sign-in proves the account exists
  const again = k.userData.acquire(A, { name: 'screens' });
  const fresh = await again.ready;
  assert.notEqual(fresh.engine, old.engine);
  assert.notEqual(fresh.engine.clientId, old.engine.clientId, 'a new mirror, registered anew');
  assert.deepEqual(fresh.engine.read('workouts'), [], 'no stale rows: it syncs from the server');
  assert.equal(k.marked(A), false, 'the mark ended');
  assert.equal(k.userData.state(A), 'open');
  again.release();
  await settle();
  assert.deepEqual(k.files.open(), []);
});

test('signing in again while the sign-out still closes the data: the new lease waits for the close and the deletion, then opens anew', async () => {
  const k = phoneKit();
  const session = fakeSession(A);
  followSignedInUser(session, k.userData);
  // A holder that lets go only later: the close waits on it.
  const run = k.userData.acquire(A, { name: 'background run' });
  const old = await run.ready;
  await old.engine.run('start_workout', { name: 'stale' });
  accountGone(k, session, A);
  session.set(A);
  const again = k.userData.acquire(A, { name: 'screens' });
  await settle();
  assert.equal(again.current(), null, 'waits: the old data is still closing');
  run.release();
  const fresh = await again.ready;
  assert.ok(k.files.log.indexOf(`delete ${fileA}`) < k.files.log.findLastIndex((l) => l.startsWith(`open ${fileA}`)), 'deleted before it opened again');
  assert.equal(opensOf(k.files.log, fileA), 2);
  assert.deepEqual(fresh.engine.read('workouts'), []);
  assert.equal(k.marked(A), false);
  again.release();
  await settle();
  assert.deepEqual(k.files.open(), []);
});

test('a real deletion: the files go, a late lease is refused, nothing reopens them; another account signing in changes nothing; the next launch ends the mark', async () => {
  const k = phoneKit();
  const session = fakeSession(A);
  followSignedInUser(session, k.userData);
  const screens = k.userData.acquire(A, { name: 'screens', halt: () => screens.release() });
  await screens.ready;
  accountGone(k, session, A);
  // A background run that read the user id before the sign-out.
  const late = k.userData.acquire(A, { name: 'background run' });
  await assert.rejects(late.ready, AccountDeletedError);
  await settle();
  assert.equal(await k.files.exists(fileA), false);
  assert.equal(await k.files.exists(`user-${A}.db`), false);
  session.set(B); // a deleted account never signs in again; someone else may
  const b = k.userData.acquire(B, { name: 'screens' });
  await b.ready;
  await assert.rejects(k.userData.acquire(A, { name: 'background run' }).ready, AccountDeletedError);
  assert.equal(opensOf(k.files.log, fileA), 1, 'never reopened');
  assert.equal(k.marked(A), true);
  await deleteDeletedAtLaunch({ signedIn: B, forgotten: k.forgotten, signOut: async () => assert.fail('B is not marked'), host: k.userData });
  assert.equal(k.forgotten.list().length, 0, 'the list holds only accounts marked since the last launch');
  b.release();
  await settle();
  assert.deepEqual(k.files.open(), []);
});

test('at launch a marked account still signed in (the app ended between the mark and its sign-out) is signed out before its files go', async () => {
  const k = phoneKit();
  const l = k.userData.acquire(A, { name: 'screens' });
  await l.ready;
  l.release();
  await settle();
  k.forget(A); // marked; the app ended before the sign-out
  const log: string[] = [];
  await deleteDeletedAtLaunch({
    signedIn: A,
    forgotten: k.forgotten,
    signOut: async () => {
      log.push('signed out');
      assert.ok(await k.files.exists(fileA), 'the files go after the sign-out');
    },
    host: k.userData,
  });
  assert.deepEqual(log, ['signed out']);
  assert.equal(await k.files.exists(fileA), false);
  assert.equal(k.marked(A), false);
});

test('signing in again when the old files cannot be deleted yet: the mark stays and the lease gets the error; Try again readmits', async () => {
  const k = phoneKit();
  const session = fakeSession(null);
  const l = k.userData.acquire(A, { name: 'screens' });
  await l.ready;
  l.release();
  await settle();
  k.forget(A);
  const holder = k.files.openSync(fileA, { useNewConnection: true }); // something keeps the file: its delete is refused
  const opened = opensOf(k.files.log, fileA);
  const warned: string[] = [];
  followSignedInUser(session, k.userData, (m) => void warned.push(m));
  session.set(A);
  await assert.rejects(k.userData.acquire(A, { name: 'screens' }).ready, /currently open/);
  assert.equal(k.marked(A), true, 'still marked: its old files are there');
  assert.equal(opensOf(k.files.log, fileA), opened, 'the old file was not opened by the host');
  assert.ok(warned.some((m) => /signed in again failed/.test(m)), 'the failure is logged');
  holder.closeSync();
  const retry = k.userData.acquire(A, { name: 'screens' }); // Try again
  const fresh = await retry.ready;
  assert.deepEqual(fresh.engine.read('workouts'), []);
  assert.equal(k.marked(A), false);
  retry.release();
  await settle();
  assert.deepEqual(k.files.open(), []);
});

test('a 401 account_deleted while the account is readmitted: the new mark stays, the waiting lease is refused and no new mirror opens', async () => {
  const k = phoneKit();
  const session = fakeSession(A);
  followSignedInUser(session, k.userData);
  // A holder that lets go only later: the readmission waits on its close.
  const run = k.userData.acquire(A, { name: 'background run' });
  await run.ready;
  accountGone(k, session, A);
  session.set(A); // signs in again: the readmission starts
  const waiting = k.userData.acquire(A, { name: 'screens' });
  await settle();
  accountGone(k, session, A); // the server answers 401 account_deleted for the new sign-in meanwhile
  run.release();
  await assert.rejects(waiting.ready, AccountDeletedError);
  await settle();
  assert.equal(k.marked(A), true, 'the later mark is not ended by the readmission that began before it');
  assert.equal(await k.files.exists(fileA), false);
  assert.equal(await k.files.exists(`user-${A}.db`), false);
  assert.equal(opensOf(k.files.log, fileA), 1, 'no new mirror');
  await assert.rejects(k.userData.acquire(A, { name: 'background run' }).ready, AccountDeletedError);
  assert.deepEqual(k.files.open(), []);
});

test('a readmission that failed does not readmit a later mark: the sign-in it answered is over', async () => {
  const k = phoneKit();
  const session = fakeSession(null);
  followSignedInUser(session, k.userData, () => {});
  const l = k.userData.acquire(A, { name: 'screens' });
  await l.ready;
  l.release();
  await settle();
  k.forget(A);
  const holder = k.files.openSync(fileA, { useNewConnection: true }); // its delete is refused: the readmission fails
  session.set(A);
  await assert.rejects(k.userData.acquire(A, { name: 'screens' }).ready, /currently open/);
  accountGone(k, session, A); // then the server answers 401 account_deleted
  holder.closeSync();
  const opened = opensOf(k.files.log, fileA);
  await assert.rejects(k.userData.acquire(A, { name: 'background run' }).ready, AccountDeletedError);
  await settle();
  assert.equal(k.marked(A), true);
  assert.equal(opensOf(k.files.log, fileA), opened, 'not opened');
  await k.userData.deleteForgotten(); // the next launch
  assert.equal(await k.files.exists(fileA), false);
  assert.equal(k.marked(A), false);
});

test('a sign-in while the launch deletes a marked account\'s files: the deletion and the readmission take turns, and a new mirror opens', async () => {
  const k = phoneKit();
  const l = k.userData.acquire(A, { name: 'screens' });
  const old = await l.ready;
  await old.engine.run('start_workout', { name: 'before the mark' });
  l.release();
  await settle();
  k.forget(A);
  const session = fakeSession(null);
  const warned: string[] = [];
  followSignedInUser(session, k.userData, (m) => void warned.push(m));
  const launch = k.userData.deleteForgotten();
  session.set(A); // signs in while the launch deletion is between the two files
  const screens = k.userData.acquire(A, { name: 'screens' });
  await launch;
  const fresh = await screens.ready;
  assert.deepEqual(warned, []);
  assert.deepEqual(fresh.engine.read('workouts'), [], 'a new mirror');
  assert.equal(k.marked(A), false);
  assert.equal(opensOf(k.files.log, fileA), 2);
  screens.release();
  await settle();
  assert.deepEqual(k.files.open(), []);
  assert.ok(await k.files.exists(fileA), 'the new mirror stays');
});

test('the launch deletion of one account does not wait on another account’s readmission', async () => {
  const k = phoneKit();
  const b = k.userData.acquire(B, { name: 'screens' });
  await b.ready;
  b.release();
  await settle();
  const session = fakeSession(A);
  followSignedInUser(session, k.userData);
  const run = k.userData.acquire(A, { name: 'background run' }); // lets go only later
  await run.ready;
  accountGone(k, session, A);
  k.forget(B); // B's files are left from before, marked after A
  session.set(A); // A's readmission waits on the run
  const launch = k.userData.deleteForgotten();
  await settle(20);
  assert.equal(await k.files.exists(`user-${B}.rel.db`), false, "B's turn is its own");
  assert.equal(k.marked(B), false);
  assert.equal(k.marked(A), true, 'A waits for its readmission');
  run.release();
  await launch;
  await settle();
  assert.equal(k.marked(A), false, 'readmitted');
  assert.deepEqual(k.files.open(), []);
});
