/// <reference types="node" />
// The signed-in scope's lifetime in React (ADR 0058), rendered with the real user data host over the
// fake expo-sqlite, which keeps the native module's rules (one cached connection per path unless
// `useNewConnection`, "database cat is already in use" on a second attach, no delete of an open file).
// These are the lifetimes that broke on the phone (smoke test, Dec 22): a remount, repeated renders, a
// StrictMode double effect, a render React abandons, sign-out then sign-in, another account, an open
// failing partway then Try again, and the background task starting with the first screens.
import { StrictMode, Suspense, type ReactElement } from 'react';
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { phoneKit, settle } from '../../test/phone-kit';
import type { UserFiles } from '../data/userFiles';
import { useLeasedScope, type LeasedScope, type ScopeParts } from './useLeasedScope';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000b2';
const fileOf = (id: string) => `user-${id}.rel.db`;
const opensOf = (log: string[], id: string) => log.filter((l) => l.startsWith(`open ${fileOf(id)}`)).length;

/** Scope parts that record their life: made over which files, started, stopped (halted), disposed. */
function partsLog() {
  const events: string[] = [];
  const made: { files: UserFiles; parts: ScopeParts & { n: number } }[] = [];
  const make = (files: UserFiles) => {
    const n = made.length;
    const parts = {
      n,
      start: () => {
        events.push(`start ${n}`);
        return () => void events.push(`stop ${n}`);
      },
      dispose: async () => {
        events.push(`dispose ${n}`);
        // What a real scope writes last (a typed value) runs on the engine before the lease ends.
        await files.engine.run('start_workout', { name: `scope ${n}` });
      },
    };
    made.push({ files, parts });
    return parts;
  };
  return { events, made, make };
}

type Kit = ReturnType<typeof phoneKit>;

function Scope({ kit, userId, make, seen }: { kit: Kit; userId: string; make: (f: UserFiles) => ScopeParts; seen: (s: LeasedScope<ScopeParts>) => void }) {
  const shown = useLeasedScope(kit.userData, userId, make);
  seen(shown);
  return null;
}

async function render(t: TestContext, node: ReactElement): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(node);
  });
  t.after(() => act(async () => r.unmount()));
  return r;
}

/** Lets the host finish opening (the catalogue's and the fake's async calls) and React apply the effect's state. */
const opened = (kit: Kit, id = A) =>
  act(async () => {
    for (let i = 0; i < 1000 && kit.userData.state(id) === 'opening'; i++) await settle(1);
    await settle(2);
  });

test('the files open in the effect, not during render; the scope is made once they are, and they close a turn after unmount, engine first', async (t) => {
  const kit = phoneKit();
  const p = partsLog();
  const states: string[] = [];
  const r = await render(t, <Scope kit={kit} userId={A} make={p.make} seen={(s) => states.push(s.kind)} />);
  assert.equal(states[0], 'opening');
  await opened(kit);
  assert.equal(states.at(-1), 'open');
  assert.deepEqual(p.events, ['start 0']);
  await act(async () => r.unmount());
  await settle();
  assert.deepEqual(p.events, ['start 0', 'stop 0', 'dispose 0']);
  assert.equal(kit.userData.state(A), 'closed');
  assert.deepEqual(kit.files.open(), []);
  const log = kit.files.log;
  assert.ok(log.indexOf('engine 0 stopped') < log.indexOf(`close ${fileOf(A)}`), 'the engine stops (its work done) before the file closes');
});

test('a remount in the same commit and repeated renders keep the open files: no second open of the file', async (t) => {
  const kit = phoneKit();
  const p = partsLog();
  const seen = () => {};
  const r = await render(t, <Scope key="first" kit={kit} userId={A} make={p.make} seen={seen} />);
  await opened(kit);
  for (let i = 0; i < 5; i++) await act(async () => r.update(<Scope key="first" kit={kit} userId={A} make={p.make} seen={seen} />));
  assert.equal(p.made.length, 1, 'renders alone make nothing');
  await act(async () => r.update(<Scope key="second" kit={kit} userId={A} make={p.make} seen={seen} />)); // a navigator replacing the screen
  await opened(kit);
  assert.equal(opensOf(kit.files.log, A), 1);
  assert.equal(p.made.length, 2);
  assert.equal(p.made[1]!.files, p.made[0]!.files, 'the new scope is made over the same open files');
  assert.equal(kit.userData.state(A), 'open');
  assert.deepEqual(p.events, ['start 0', 'stop 0', 'dispose 0', 'start 1']);
});

test('StrictMode’s double effect: one opening, one connection, one scope, and nothing left after unmount', async (t) => {
  const kit = phoneKit();
  const p = partsLog();
  const r = await render(
    t,
    <StrictMode>
      <Scope kit={kit} userId={A} make={p.make} seen={() => {}} />
    </StrictMode>,
  );
  await opened(kit);
  assert.equal(opensOf(kit.files.log, A), 1);
  assert.equal(p.made.length, 1);
  await act(async () => r.unmount());
  await settle();
  assert.deepEqual(kit.files.open(), []);
});

test('a render React abandons (a sibling suspends on the first mount) opens nothing and leaves no lease', async (t) => {
  const kit = phoneKit();
  const p = partsLog();
  let resolve!: () => void;
  let ready = false;
  const pending = new Promise<void>((r) => (resolve = () => ((ready = true), r())));
  const Suspends = () => {
    if (!ready) throw pending;
    return null;
  };
  const r = await render(
    t,
    <Suspense fallback={null}>
      <Scope kit={kit} userId={A} make={p.make} seen={() => {}} />
      <Suspends />
    </Suspense>,
  );
  await settle();
  assert.deepEqual(kit.files.open(), [], 'nothing opened while the render was not committed');
  await act(async () => resolve());
  await opened(kit);
  assert.equal(opensOf(kit.files.log, A), 1);
  await act(async () => r.unmount());
  await settle();
  assert.deepEqual(kit.files.open(), []);
});

test('sign-out halts the scope at once, closes the files when it unmounts; signing in again opens afresh', async (t) => {
  const kit = phoneKit();
  const p = partsLog();
  const r = await render(t, <Scope kit={kit} userId={A} make={p.make} seen={() => {}} />);
  await opened(kit);
  let ended = false;
  const ending = kit.userData.end(A).then(() => (ended = true)); // the session store's sign-out
  await settle();
  assert.deepEqual(p.events, ['start 0', 'stop 0'], 'syncing and the live channel stop before anything else');
  assert.equal(ended, false, 'the screens still hold the files');
  await act(async () => r.update(<></>)); // the signed-in layout renders nothing signed out
  await ending;
  assert.equal(kit.userData.state(A), 'closed');
  assert.deepEqual(kit.files.open(), []);
  await act(async () => r.update(<Scope kit={kit} userId={A} make={p.make} seen={() => {}} />));
  await opened(kit);
  assert.equal(opensOf(kit.files.log, A), 2);
  assert.notEqual(p.made[1]!.files.engine, p.made[0]!.files.engine, 'a fresh engine, never the stopped one');
  assert.deepEqual(p.made[1]!.files.engine.read('workouts').map((w) => w.name), ['scope 0'], 'the scope’s last write landed before the file closed');
});

test('another account signs in: the one before closes, the new one opens on its own file', async (t) => {
  const kit = phoneKit();
  const p = partsLog();
  const r = await render(t, <Scope key={A} kit={kit} userId={A} make={p.make} seen={() => {}} />);
  await opened(kit);
  const ending = kit.userData.end(A);
  await act(async () => r.update(<Scope key={B} kit={kit} userId={B} make={p.make} seen={() => {}} />));
  await ending;
  await opened(kit, B);
  assert.equal(kit.userData.state(A), 'closed');
  assert.equal(kit.userData.state(B), 'open');
  assert.deepEqual(kit.files.open().map((c) => c.path), [fileOf(B)]);
});

test('a first open that fails partway shows the error; Try again opens from scratch', async (t) => {
  const kit = phoneKit();
  await kit.deviceCatalog.ready();
  kit.files.failNext(/CREATE TABLE/, 'disk I/O error (on purpose)');
  const p = partsLog();
  let last = { kind: 'opening' } as LeasedScope<ScopeParts>;
  await render(t, <Scope kit={kit} userId={A} make={p.make} seen={(s) => (last = s)} />);
  await opened(kit);
  assert.equal(last.kind, 'failed');
  assert.match(String((last as { error: unknown }).error), /disk I\/O error/, 'the error itself, not a second one from reopening');
  assert.deepEqual(kit.files.open(), []);
  await act(async () => (last as { retry: () => void }).retry());
  await opened(kit);
  assert.equal(last.kind, 'open');
  assert.equal(opensOf(kit.files.log, A), 2);
});

test('the background task running during the first mount: one opening, one engine for both', async (t) => {
  const kit = phoneKit();
  const p = partsLog();
  const run = kit.userData.acquire(A, { name: 'background run' });
  await render(t, <Scope kit={kit} userId={A} make={p.make} seen={() => {}} />);
  await opened(kit);
  assert.equal((await run.ready).engine, p.made[0]!.files.engine);
  run.release();
  await settle();
  assert.equal(kit.userData.state(A), 'open', 'the screens still hold it');
  assert.equal(opensOf(kit.files.log, A), 1);
});
