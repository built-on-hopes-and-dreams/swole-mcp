/// <reference types="node" />
// The signed-in gate rendered in Node with a real engine (Node SQLite) behind a fake server: once the
// app is shown it stays mounted through a snapshot, and the root Stack doesn't re-render on a command,
// a sync or a /me refetch; onboarding finishing swaps the stacks.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { act, create } from 'react-test-renderer';
import type { Rec, SyncPullResponse, SyncSnapshotResponse } from '@swole/shared';
import { testEngine } from '../../test/node-sqlite';
import { stack } from '../../test/stubs/expo-router';
import { me } from '../../test/stubs/me';
import { scope } from '../../test/stubs/user-scope';
import { ServerTimeoutError, type SyncTransport } from '../data/engine';
import { ProfileGate } from './ProfileGate';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ME = '00000000-0000-4000-8000-0000000000a1';
const AT = '2026-12-01T10:00:00.000Z';
const profile = (over: Rec = {}): Rec => ({ owner_id: ME, username: 'sam', display_name: 'Sam', birth_date: '1990-01-01', sex: 'unspecified', stature_m: 1.8, unit_system: 'metric', onboarded_at: AT, created_at: AT, version: 1, ...over });

/** A server holding one profile row: snapshots page it in, a pull brings what `next` holds once, `reset` asks for a snapshot. */
function fakeServer() {
  const s = { row: profile(), seq: 10, next: [] as Rec[], reset: false, lastMutationId: 0 };
  const transport: Partial<SyncTransport> = {
    register: async () => ({ clientId: randomUUID(), lastMutationId: 0 }),
    catalog: async (domain, since) => ({ domain, rev: 0, since, tables: {} }),
    snapshot: async (): Promise<SyncSnapshotResponse> => ({ s: s.seq, tables: [{ table: 'profiles', rows: [s.row] }], next: null }),
    pull: async ({ cursor }): Promise<SyncPullResponse> => {
      if (s.reset) {
        s.reset = false;
        return { reset: true };
      }
      const rows = s.next.map((row) => ({ tbl: 'profiles', key: { owner_id: ME }, op: 'upsert' as const, row, seq: ++s.seq, by: { kind: 'app' as const, name: 'Swole', clientId: randomUUID() } }));
      s.next = [];
      return { rows, cursor: Math.max(cursor, s.seq), more: false, lastMutationId: s.lastMutationId, catalog: { exercises: 0, foods: 0 } };
    },
    push: async (body) => {
      s.lastMutationId = body.mutations.at(-1)!.id;
      return { results: body.mutations.map((m) => ({ id: m.id, status: 'committed' as const, seq: ++s.seq, notices: [] })), lastMutationId: s.lastMutationId };
    },
  };
  return { s, transport };
}

const closeAfter = (t: TestContext, r: () => ReturnType<typeof create> | undefined) => t.after(() => act(async () => r()?.unmount()));

async function shown(t: TestContext, row: Rec) {
  const server = fakeServer();
  server.s.row = row;
  const { engine } = testEngine(ME, { transport: server.transport });
  scope.engine = engine;
  me.set({ data: { id: ME }, isError: false, isFetching: false });
  stack.renders = stack.mounts = stack.unmounts = 0;
  let r!: ReturnType<typeof create>;
  closeAfter(t, () => r);
  await act(async () => {
    r = create(<ProfileGate />);
  });
  // A brand-new phone: the skeleton until the first sync brings the profile row.
  assert.equal(stack.mounts, 0);
  assert.match(JSON.stringify(r.toJSON()), /Getting your data from Swole/, 'and it says what it waits for');
  await act(async () => engine.sync());
  assert.equal(engine.status().lastError, null);
  assert.equal(stack.mounts, 1, 'the app is shown once the row is on the phone');
  return { engine, server, r };
}

test('once shown, the app stays mounted through a snapshot, and nothing re-renders the Stack but onboarding', async (t) => {
  const { engine, server, r } = await shown(t, profile());
  const renders = stack.renders;
  const guards = () => r.root.findAll((n) => (n.type as unknown) === 'Stack.Protected').map((n) => n.props.guard);
  assert.deepEqual(guards(), [true, false], '(main), not onboarding');

  // A command on the profile (and one elsewhere) runs on the phone at once.
  await act(async () => void (await engine.run('update_profile', { displayName: 'Sammy' })));
  await act(async () => void (await engine.run('create_exercise', { name: 'Ring dip', muscles: [{ slug: 'chest', share: 1 }], bodyFraction: 0.95, metrics: ['load', 'reps'], oneSideAtATime: false })));
  assert.equal(engine.aggregate('profile', {})!.value.displayName, 'Sammy');
  // A sync: the push is taken and a pull brings another phone's edit of the profile.
  server.s.next = [profile({ display_name: 'Sam S', version: 3 })];
  await act(async () => engine.sync());
  assert.equal(engine.aggregate('profile', {})!.value.displayName, 'Sam S');
  // /me read again.
  await act(async () => me.set({ isFetching: true }));
  await act(async () => me.set({ isFetching: false, data: { id: ME } }));
  // The server asks for a snapshot: staged, then swapped in one transaction.
  server.s.reset = true;
  server.s.row = profile({ display_name: 'Snap', version: 4 });
  await act(async () => engine.sync());
  assert.equal(engine.aggregate('profile', {})!.value.displayName, 'Snap');

  assert.equal(stack.unmounts, 0, 'never unmounted');
  assert.equal(stack.mounts, 1);
  assert.equal(stack.renders, renders, 'no command, sync, snapshot or /me read re-rendered the Stack');
});

test('finishing onboarding swaps the stacks without remounting the app', async (t) => {
  const { engine, server, r } = await shown(t, profile({ onboarded_at: null }));
  const guards = () => r.root.findAll((n) => (n.type as unknown) === 'Stack.Protected').map((n) => n.props.guard);
  assert.deepEqual(guards(), [false, true], 'onboarding first');
  server.s.next = [profile({ version: 2 })];
  await act(async () => engine.sync());
  assert.deepEqual(guards(), [true, false]);
  assert.equal(stack.mounts, 1);
  assert.equal(stack.unmounts, 0);
  // Whatever a later sync brings, an open app is never taken back to onboarding.
  server.s.next = [profile({ onboarded_at: null, version: 3 })];
  await act(async () => engine.sync());
  assert.equal(engine.read('profiles')[0]!.onboarded_at, null);
  assert.deepEqual(guards(), [true, false]);
});

/** The gate's words when the first sync fails with nothing on the phone yet. */
async function firstLoadFails(t: TestContext, failure: unknown): Promise<string> {
  const { engine } = testEngine(ME, { transport: { register: () => Promise.reject(failure) }, log: () => {} });
  scope.engine = engine;
  me.set({ data: { id: ME }, isError: false, isFetching: false });
  let r!: ReturnType<typeof create>;
  closeAfter(t, () => r);
  await act(async () => {
    r = create(<ProfileGate />);
  });
  await act(async () => engine.sync());
  return JSON.stringify(r.toJSON());
}

test('a first load whose server call got no answer in time says the server is slow, not to check the connection', async (t) => {
  const offline = await firstLoadFails(t, Object.assign(new Error('Network request failed'), { status: 0 }));
  assert.match(offline, /Can't reach Swole\./);
  assert.match(offline, /Check your connection/);
  const slow = await firstLoadFails(t, new ServerTimeoutError());
  assert.match(slow, /Swole is slow to answer\./);
  assert.match(slow, /didn't answer in time/);
  assert.doesNotMatch(slow, /Check your connection/);
});
