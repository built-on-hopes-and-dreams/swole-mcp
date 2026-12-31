import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { createServerViews } from './serverViews';

const ME = '11111111-1111-4111-8111-111111111111';
const THEM = '22222222-2222-4222-8222-222222222222';
const POST = '33333333-3333-4333-8333-333333333333';
const mine = `workout.${ME}.${POST}`;
const theirs = `workout.${THEM}.${POST}`;
const settle = () => new Promise((r) => setTimeout(r, 0));

/** A client with one cached query per key, and the keys each changed() marks for reading again. */
function setup() {
  const qc = new QueryClient();
  const keys = [['agents'], ['agents', 'changes', 'c1'], ['social', 'feed'], ['social', 'profile', 'me', null, 'items'], ['social', 'item', mine], ['social', 'item', mine, 'comments'], ['social', 'item', theirs], ['social', 'requests'], ['social', 'me']];
  for (const k of keys) qc.setQueryData(k, 1);
  const stale = () => keys.filter((k) => qc.getQueryState(k)?.isInvalidated).map((k) => k.join('/'));
  return { qc, stale, views: createServerViews(qc, ME) };
}

test('a change to any kind reads the agents and their changes again; a workout or share also your posts', async () => {
  const a = setup();
  a.views.changed('templates');
  a.views.changed('exercises');
  assert.deepEqual(a.stale(), [], 'read once, after the whole page');
  await settle();
  assert.deepEqual(a.stale(), ['agents', 'agents/changes/c1']);
  const b = setup();
  b.views.changed('templates');
  b.views.changed('workouts');
  await settle();
  assert.deepEqual(
    b.stale(),
    ['agents', 'agents/changes/c1', 'social/feed', 'social/profile/me//items', `social/item/${mine}`, `social/item/${mine}/comments`],
    "someone else's post, friend requests and the like stay",
  );
});

test("while the user's own change to an agent is on its way, the list is left to its answer", async () => {
  const { qc, stale, views } = setup();
  let finish = () => {};
  const gate = new Promise<void>((r) => (finish = r));
  const m = qc.getMutationCache().build(qc, { mutationKey: ['agents', 'scopes', 'c1'], mutationFn: () => gate });
  const done = m.execute(undefined);
  views.changed('templates');
  await settle();
  assert.deepEqual(stale(), []);
  finish();
  await done;
});

test('a first read still loading when the change lands is started over, so it brings the new version', async () => {
  const qc = new QueryClient();
  let server = 'old';
  const reads: string[] = [];
  const answers: Array<() => void> = [];
  const observer = new QueryObserver(qc, {
    queryKey: ['agents'],
    queryFn: () => {
      const seen = server; // what the server had when this read started
      return new Promise<string>((r) => answers.push(() => (reads.push(seen), r(seen))));
    },
  });
  const off = observer.subscribe(() => {});
  await settle();
  server = 'new';
  createServerViews(qc, ME).changed('templates');
  await settle();
  answers.forEach((a) => a());
  await settle();
  assert.equal(qc.getQueryData(['agents']), 'new');
  off();
});

test("a new version of the profile reads again whether you are a minor (the server's rule, not the phone's)", async () => {
  const a = setup();
  a.views.changed('profiles');
  await settle();
  assert.deepEqual(a.stale(), ['agents', 'agents/changes/c1', 'social/me']);
  const b = setup();
  b.views.changed('workouts');
  await settle();
  assert.ok(!b.stale().includes('social/me'), 'only the profile moves it');
});

test('something between you and others: every card of them is read again, never your own settings; coming back asks for what waits', async () => {
  const keys = [['social', 'requests'], ['social', 'notifications'], ['social', 'friends'], ['social', 'profile', 'ines', null], ['social', 'search', 'ines'], ['social', 'me'], ['agents']];
  const old = async (ask: 'people' | 'waiting') => {
    const qc = new QueryClient();
    for (const key of keys) qc.setQueryData(key, 1);
    createServerViews(qc, ME)[ask]();
    await settle();
    return keys.filter((key) => qc.getQueryState(key)?.isInvalidated).map((key) => key.join('/'));
  };
  assert.deepEqual(await old('people'), ['social/requests', 'social/notifications', 'social/friends', 'social/profile/ines/', 'social/search/ines']);
  assert.deepEqual(await old('waiting'), ['social/requests', 'social/notifications']);
});
