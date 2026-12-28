/// <reference types="node" />
// The real signed-in scope (user/scopeStores.ts createUserScope) in the real provider
// (user/ScopeProvider.tsx) over the real user data host on the fake expo-sqlite: what the user typed
// and hasn't sent (the running workout's name, the template editor's unsaved draft) is written when
// the scope goes, before its lease ends and the host stops the engine and closes the file, and it is
// there when the user signs in again.
import { use } from 'react';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { phoneKit, settle } from '../../test/phone-kit';
import { draftsTable } from '../data/engine';
import type { UserFiles } from '../data/userFiles';
import { ScopeProvider } from './ScopeProvider';
import { createUserScope, type ScopeServices } from './scopeStores';
import { UserScopeContext, type UserScope } from './UserScope';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const A = '00000000-0000-4000-8000-0000000000a1';

/** The phone's services, none running: no live channel, the app always in front, nothing started. */
const services: ScopeServices = {
  live: { transport: { open: () => () => {} }, foreground: { active: () => true, subscribe: () => () => {} } },
  onBackground: () => () => {},
  announce: () => {},
  openRefusals: () => {},
  start: () => () => {},
};

function Probe({ seen }: { seen: (s: UserScope) => void }) {
  const s = use(UserScopeContext);
  if (s) seen(s);
  return null;
}

test('the scope writes what was typed when it goes (workout name, then template draft), and the lease ends only after: the engine stops after both', async (t) => {
  const k = phoneKit();
  const log = k.files.log;
  const made: UserFiles[] = [];
  const make = (files: UserFiles) => {
    made.push(files);
    // The test's own ears on the file: when each write lands.
    files.engine.subscribe(['workouts'], () => void log.push('workout written'));
    files.engine.subscribe([draftsTable('template')], () => void log.push('template draft written'));
    return createUserScope(files, services);
  };
  let scope: UserScope | null = null;
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(
      <ScopeProvider host={k.userData} catalogue={k.deviceCatalog} make={make} userId={A}>
        <Probe seen={(s) => (scope = s)} />
      </ScopeProvider>,
    );
  });
  t.after(() => act(async () => r.unmount()));
  await act(async () => {
    for (let i = 0; i < 1000 && !scope; i++) await settle(1);
  });
  assert.ok(scope, 'the scope is made once the files are open');
  const s = scope as UserScope;
  await act(async () => {
    s.activeWorkout.actions.start();
    await s.engine.settled();
  });
  const workoutId = s.activeWorkout.getState().workout!.id;
  await act(async () => {
    s.activeWorkout.actions.rename('Typed, not sent'); // sent once typing pauses
    s.templates.editor.actions.open(null);
    s.templates.editor.actions.rename('Unsaved draft'); // written once the editor pauses
  });
  log.length = 0;
  await act(async () => r.unmount());
  await act(async () => settle());
  assert.equal(k.userData.state(A), 'closed');
  const at = (what: string) => {
    const i = log.indexOf(what);
    assert.ok(i >= 0, `${what}: ${log.join(' / ')}`);
    return i;
  };
  assert.ok(at('workout written') < at('stop engine 0'), 'the typed name is on the file before the engine stops');
  assert.ok(at('template draft written') < at('stop engine 0'), 'the draft is on the file before the engine stops');
  assert.ok(at('stop engine 0') < at(`close user-${A}.db`) && at(`close user-${A}.db`) < at(`close user-${A}.rel.db`), 'then the cache file, then the user file');

  // Signed in again: both are there.
  const again = k.userData.acquire(A, { name: 'screens' });
  const { engine } = await again.ready;
  assert.equal(engine.read('workouts', { id: workoutId })[0]?.name, 'Typed, not sent');
  assert.equal(engine.drafts.get<{ name: string }>('template', 'editor')?.name, 'Unsaved draft');
  again.release();
  await settle();
});

test('a file that couldn’t be changed for this version: a full phone is told so, anything else in its own words, and both say nothing was changed', async (t) => {
  const k = phoneKit();
  const make = () => assert.fail('nothing opened');
  for (const [error, words] of [
    [new Error('Error code 13: database or disk is full'), /Your phone is full\..*Nothing on this phone was changed/s],
    [new AggregateError([new Error('database or disk is full'), new Error('close failed')], 'both'), /Your phone is full/],
    [new Error('no such column: x'), /Couldn't open your data\..*Nothing on this phone was changed.*no such column: x/s],
  ] as const) {
    const ready = Promise.reject(error);
    ready.catch(() => {});
    const host = { acquire: (userId: string) => ({ userId, ready, current: () => null, release: () => {} }) };
    let r!: ReactTestRenderer;
    await act(async () => {
      r = create(
        <ScopeProvider host={host} catalogue={k.deviceCatalog} make={make} userId={A}>
          {null}
        </ScopeProvider>,
      );
    });
    t.after(() => act(async () => r.unmount()));
    await act(async () => settle());
    assert.match(JSON.stringify(r.toJSON()), words);
    assert.match(JSON.stringify(r.toJSON()), /Try again/);
  }
});
