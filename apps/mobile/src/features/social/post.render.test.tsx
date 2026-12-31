/// <reference types="node" />
// A post: a tap on the cheer button cheers, holding it says who did; its own page has no button that opens it again; medals stand on the
// exercise and the set that earned them; comments are written, sent, kept when they fail, and deleted by an icon that asks first.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { resolveUnits, type FeedItem } from '@swole/shared';
import { server } from '../../../test/stubs/api-client';
import { opened } from '../../../test/stubs/dialog';
import { router } from '../../../test/stubs/expo-router';
import { tooltip } from '../../../test/stubs/tooltip';
import { scope } from '../../../test/stubs/user-scope';
import { lifestyleEngine } from '../../../test/lifestyle-kit';
import { Comments } from './Comments';
import { FeedCard, PostSets } from './FeedCard';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const units = resolveUnits({ system: 'metric', custom: {} });
const person = (n: number, name: string) => ({ id: `00000000-0000-4000-8000-00000000000${n}`, username: name.toLowerCase(), displayName: name, avatarUrl: null, relationship: 'friends', requestId: null, isPrivate: false, bio: '' });
const set = (id: string, load: number) => ({ id, type: 'main', values: { load, reps: 12 }, done: true });
const rec = (kind: string, setId: string | null, value: number | null) => ({ kind, rank: 1, value, setId, exerciseInstanceId: 'e1', exerciseId: 'cat-butterfly' });
const item = (over: object = {}) =>
  ({
    key: 'k', ref: { kind: 'workout' }, owner: person(2, 'Maya'), at: '2026-12-31T06:00:00Z', edited: false, share: null, cheers: 2, cheered: false, comments: 1, companions: [], media: [],
    workout: {
      id: 'w', name: 'Push', startedAt: '2026-12-31T05:00:00Z', endedAt: '2026-12-31T06:00:00Z', note: null, counted: ['main'], weightsHidden: false, bodyFiguresHidden: false,
      exercises: [{ id: 'e1', exerciseId: 'cat-butterfly', name: 'Butterfly', metrics: ['load', 'reps'], sets: [set('s1', 30), set('s2', 30), set('s3', 60)] }],
      records: [rec('session_volume', null, 1440), rec('e1rm', 's3', 84), rec('heaviest', 's3', 60)],
    },
    ...over,
  }) as unknown as FeedItem;

async function draw(t: TestContext, el: React.ReactElement) {
  scope.engine ??= lifestyleEngine().engine;
  scope.library = { get: () => undefined, subscribe: () => () => {}, getSnapshot: () => 0, version: () => 0 } as unknown as typeof scope.library;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } } });
  let r!: ReactTestRenderer;
  await act(async () => void (r = create(<QueryClientProvider client={client}>{el}</QueryClientProvider>)));
  t.after(() => act(async () => r.unmount()));
  const button = (label: string) => r.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === label && n.props.accessibilityRole === 'button')[0];
  return { r, button, text: () => JSON.stringify(r.toJSON()), settle: () => act(async () => void (await new Promise((f) => setTimeout(f, 5)))) };
}

test('a tap cheers and a hold only shows who did, by its number and names', async (t) => {
  const cheers: boolean[] = [];
  opened.sheets = [];
  server.answer = (_m, path) => (assert.match(path, /\/cheers$/), { users: [person(3, 'Theo'), person(4, 'Ines')] });
  const { button } = await draw(t, <FeedCard item={item()} units={units} onCheer={(on) => cheers.push(on)} />);
  await act(async () => button('Cheer')!.props.onPress());
  assert.deepEqual([cheers, opened.sheets.length], [[true], 0]);
  await act(async () => button('Cheer')!.props.onLongPress());
  assert.deepEqual([cheers, opened.sheets.length], [[true], 1]);
  // A screen reader has it as an action of the button.
  assert.deepEqual(button('Cheer')!.props.accessibilityActions, [{ name: 'hold', label: 'See who cheered' }]);
  await act(async () => button('Cheer')!.props.onAccessibilityAction({ nativeEvent: { actionName: 'hold' } }));
  assert.equal(opened.sheets.length, 2);
  const sheet = await draw(t, <>{opened.sheets[0]!()}</>);
  assert.match(sheet.text(), /2 cheers/);
  await sheet.settle();
  const said = sheet.text();
  assert.ok(said.includes('Theo') && said.includes('Ines') && !said.includes('Remove'), 'who, and nothing to remove on a post that is not yours');
  assert.ok(sheet.button('Theo, open profile'));
});

test('the list that could not be loaded says so under the number', async (t) => {
  opened.sheets = [];
  server.answer = () => {
    throw new Error('out of reach');
  };
  const { button } = await draw(t, <FeedCard item={item({ cheers: 12 })} units={units} onCheer={() => {}} />);
  await act(async () => button('Cheer')!.props.onLongPress());
  const sheet = await draw(t, <>{opened.sheets[0]!()}</>);
  await sheet.settle();
  assert.match(sheet.text(), /12 cheers.*Couldn't load who cheered/);
});

test('with no cheers a hold says that and opens nothing', async (t) => {
  opened.sheets = [];
  const { button } = await draw(t, <FeedCard item={item({ cheers: 0 })} units={units} onCheer={() => assert.fail('a hold is not a cheer')} />);
  await act(async () => button('Cheer')!.props.onLongPress());
  assert.deepEqual([opened.sheets.length, tooltip.shown], [0, 'No cheers yet']);
  tooltip.shown = null;
});

test('in a list the comment button opens the post to write; the page of a post has nothing that opens it again', async (t) => {
  const went: unknown[] = [];
  const push = router.push;
  router.push = (to) => void went.push(to);
  t.after(() => (router.push = push));
  const list = await draw(t, <FeedCard item={item()} units={units} onCheer={() => {}} />);
  await act(async () => list.button('Comment')!.props.onPress());
  assert.deepEqual(went, [{ pathname: '/social/post/[key]', params: { key: 'k', write: '1' } }]);
  went.length = 0;
  const page = await draw(t, <FeedCard item={item()} units={units} opened onCheer={() => {}} />);
  for (const b of page.r.root.findAll((n) => typeof n.type === 'string' && typeof n.props.onPress === 'function')) await act(async () => b.props.onPress());
  assert.equal(went.some((x) => JSON.stringify(x).includes('/social/post/')), false);
});

test('medals stand on the exercise and on the set that earned them', async (t) => {
  const whole = await draw(t, <PostSets workout={item().workout} units={units} />);
  assert.ok(whole.button('Butterfly: 2 PRs, best gold'));
  const medals = whole.r.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityRole === 'image').length;
  assert.equal(medals, 3, "the exercise's, the third set's, and all its sets together");
  assert.match(whole.text(), /All sets together 1,440 kg/);
});

test('comments: the box sends and keeps what failed; the bin asks, then deletes', async (t) => {
  const calls: string[] = [];
  let up = false;
  const mine = { id: '00000000-0000-4000-8000-0000000000c1', author: person(1, 'Me'), body: 'Good', at: '2026-12-31T07:00:00Z', mine: true };
  server.answer = (method, path, body) => {
    calls.push(`${method} ${path.split('/').at(-1)}`);
    if (method === 'GET') return { comments: [mine] };
    if (!up) throw new Error('out of reach');
    return method === 'POST' ? { id: (body as { body: string }).body } : { ok: true };
  };
  const { r, button, settle, text } = await draw(t, <Comments itemKey="k" mine={false} write={false} onReport={() => {}} />);
  await settle();
  assert.match(text(), /1 comment/);
  assert.equal(button('Report comment'), undefined, 'your own');
  const box = () => r.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === 'Add a comment')[0]!;
  assert.equal(button('Send comment')!.props.disabled, true);
  await act(async () => box().props.onChangeText('Strong!'));
  await act(async () => button('Send comment')!.props.onPress());
  await settle();
  assert.equal(box().props.value, 'Strong!', 'kept');
  up = true;
  await act(async () => button('Send comment')!.props.onPress());
  await settle();
  assert.equal(box().props.value, '');
  await act(async () => button('Delete comment')!.props.onPress());
  await settle();
  assert.ok(calls.includes('DELETE 00000000-0000-4000-8000-0000000000c1'));
});
