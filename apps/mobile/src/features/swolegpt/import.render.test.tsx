/// <reference types="node" />
// Bringing a SwoleGPT account over, as the phone shows it: nothing can be sent before what only they can say is said,
// nothing is chosen for them, and a refusal or a save that came to nothing is on the screen.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AGGREGATES, DEFAULT_PRIVACY, type PrivacySettings, type SwoleGptReview, type SwoleGptView } from '@swole/shared';
import { server } from '../../../test/stubs/api-client';
import { browser } from '../../../test/stubs/browser';
import { scope } from '../../../test/stubs/user-scope';
import { lifestyleEngine } from '../../../test/lifestyle-kit';
import { ApiError } from '../../api/request';
import { createLiveMarks } from '../../data/marks';
import { Begin } from './Begin';
import { Refused, Saved, Saving } from './Ended';
import { Meals } from './Meals';
import { Review } from './Review';
import { NOTHING_CHOSEN, unsettled, withOffer } from './choices';
import { PickerHost } from '../../ui/picker/PickerHost';
import { useSwoleGpt } from './data';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const W = '00000000-0000-4000-8000-0000000000a1';
const S = '00000000-0000-4000-8000-0000000000b1';
const NONE = { workouts: 0, templates: 0, routines: 0, exercises: 0, foods: 0, entries: 0, weights: 0 };
const rule = { climb: 'reps' as const, from: 5, to: 8, step: 1, loadStepKg: 2.5, missLimit: null, deloadPercent: null, sets: [] };
const offer = (id: string, exerciseId: string, more = {}) => ({ id, exerciseId, exercise: 'Bench press', template: `Push ${id}`, was: '5 to 8 reps', rule, why: null, metrics: ['load', 'reps'], ...more });
const review: SwoleGptReview = {
  id: 'r1',
  adds: { ...NONE, workouts: 1240, entries: 3 },
  from: '2026-09-01',
  to: '2026-12-20',
  changed: [{ rule: 'late_end', title: 'Workouts that ended too late', count: 2 }],
  left: [{ rule: 'chats', title: 'Chats', count: 7 }],
  overlaps: [{ id: W, old: { name: 'Old push', startedAt: '2026-12-01T10:00:00.000Z', endedAt: null }, swole: { name: 'Push', startedAt: '2026-12-01T10:05:00.000Z', endedAt: null } }],
  foodDays: [{ day: '2026-12-02', old: 3, swole: 4 }],
  offers: [offer('o1', 'e1'), offer('o2', 'e1'), offer('o3', 'e2', { rule: null, why: 'has_rule' })],
  countsAll: false,
};
const start: SwoleGptView = { state: 'start', needs: null, timeZone: null, zones: ['Asia/Kolkata'] };

const turn = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))));
const text = (r: ReactTestRenderer) => JSON.stringify(r.toJSON());
const find = (r: ReactTestRenderer, label: string) => r.root.findAll((n) => (n.props.label === label || n.props.title === label || n.props.accessibilityLabel === label) && typeof (n.props.onPress ?? n.props.onToggle) === 'function')[0]!;
const press = async (r: ReactTestRenderer, label: string) => {
  const n = find(r, label);
  assert.ok(n, `no “${label}”`);
  await act(async () => (n.props.onPress ?? n.props.onToggle)());
  await turn();
};

/** The page as its route draws it, over a server that holds one import. */
function Page() {
  const v = useSwoleGpt().data;
  if (!v) return null;
  if (v.state === 'start') return <Begin zone="Asia/Kolkata" problem={null} />;
  if (v.state === 'meals') return <Meals view={v} />;
  if (v.state === 'review') return <Review review={v.review} failure={v.failure} />;
  if (v.state === 'refused') return <Refused view={v} />;
  if (v.state === 'saving') return <Saving />;
  return <Saved view={v} onAgain={() => {}} />;
}
async function page(t: TestContext, at: SwoleGptView, privacy: PrivacySettings = DEFAULT_PRIVACY, minor = false) {
  const { engine, sql } = lifestyleEngine();
  const { owner_id: owner } = sql.getFirstSync<{ owner_id: string }>('SELECT owner_id FROM main.profiles')!;
  for (const [table, rows] of Object.entries(AGGREGATES.privacy.toRows(owner, { ...privacy, bio: '' }, {})))
    for (const row of rows) {
      const all = { ...row, ...(table === 'privacy_settings' ? { seq: 1, version: 1 } : {}) };
      sql.runSync(`INSERT INTO main.${table} (${Object.keys(all).join(', ')}) VALUES (${Object.keys(all).map(() => '?').join(', ')})`, ...Object.values(all).map((v) => (typeof v === 'boolean' ? Number(v) : (v as string | number))));
    }
  scope.engine = engine;
  scope.marks = createLiveMarks({ versionOf: () => null });
  const s = { at, sent: [] as { what: string; body: unknown }[], refuse: null as ApiError | null };
  server.answer = (method, path, body) => {
    if (path === '/v1/social/me') return { settings: privacy, bio: '', minor };
    if (method === 'GET') return s.at;
    s.sent.push({ what: `${method} ${path}`, body });
    if (s.refuse) throw s.refuse;
    if (path.endsWith('/start')) return { url: 'https://old.test/sign-in' };
    if (path.endsWith('/finish')) return (s.at = { state: 'review', review, failure: null });
    if (method === 'DELETE') return (s.at = start);
    if (path.endsWith('/meals')) return (s.at = { state: 'review', review, failure: null });
    return (s.at = { state: 'saving' });
  };
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  let r!: ReactTestRenderer;
  await act(async () => void (r = create(<QueryClientProvider client={qc}><PickerHost><Page /></PickerHost></QueryClientProvider>)));
  t.after(() => act(async () => (r.unmount(), qc.clear())));
  await turn();
  return { r, s, again: async () => (await act(async () => void (await qc.invalidateQueries())), turn()) };
}

test('sign in: the two things to do first, then the browser, then the review', async (t) => {
  const { r, s } = await page(t, start);
  const sent = () => s.sent.map((x) => x.what);
  await press(r, 'Sign in to SwoleGPT');
  assert.match(text(r), /Tick both once they are done/);
  assert.deepEqual(s.sent, []);
  await press(r, 'Finish any workout still running');
  await press(r, 'Open the app once while online');
  // Closed without signing in: nothing is sent back, and they are where they were.
  await press(r, 'Sign in to SwoleGPT');
  assert.deepEqual(sent(), ['POST /v1/swolegpt/start']);
  assert.match(text(r), /Where you trained/);
  // Not allowed there: said here.
  browser.back = () => ({ type: 'success', url: 'swole://swolegpt/return?error=access_denied&state=x' });
  await press(r, 'Sign in to SwoleGPT');
  assert.match(text(r), /wasn’t allowed to share your records/);
  browser.back = () => ({ type: 'success', url: 'swole://swolegpt/return?code=c&state=x' });
  await press(r, 'Sign in to SwoleGPT');
  assert.deepEqual(s.sent.at(-1), { what: 'POST /v1/swolegpt/finish', body: { state: 'x', code: 'c' } });
  assert.match(text(r), /Coming over/);
});

test('who will see what comes over stands at the start, as their own setting has it', async (t) => {
  const to = (workouts: 'everyone' | 'friends' | 'only_me', account: 'public' | 'private') => ({ ...DEFAULT_PRIVACY, account, audiences: { ...DEFAULT_PRIVACY.audiences, workouts } });
  for (const [said, privacy, minor] of [['Friends', DEFAULT_PRIVACY, false], ['Only me', to('only_me', 'private'), false], ['Everyone', to('everyone', 'public'), false], ['Friends', to('everyone', 'private'), false], ['Friends', to('everyone', 'public'), true]] as const) {
    const { r } = await page(t, start, privacy, minor);
    assert.match(text(r), /Who will see these workouts/);
    // Until the server has said who is a minor, it only says whose setting it goes by.
    for (let i = 0; i < 100 && find(r, 'Your privacy settings'); i++) await turn();
    assert.ok(find(r, said), said);
  }
});

test('review: everything is shown, nothing is chosen for them, and what they chose is what is sent', async (t) => {
  const { r, s, again } = await page(t, { state: 'review', review, failure: null });
  const all = text(r);
  for (const said of ['1,240', '1 Sep 2026 to 20 Dec 2026', '1 to choose', '0 of 2 on', 'What stays behind']) assert.ok(all.includes(said), said);
  for (const [fold, held] of [['What changes, 2', ['Workouts that ended too late']], ['What stays behind, 7', ['Chats']], ['Progression rules, 0 of 2 on', ['It has a rule in Swole already', 'Was: 5 to 8 reps']]] as const) {
    await press(r, fold);
    for (const said of held) assert.ok(text(r).includes(said), said);
  }
  assert.doesNotMatch(all, /Your own foods/);
  // Asked to save, it opens the first choice that is open, then the next one.
  await press(r, 'Bring it over');
  // Closed and asked once more, it opens again.
  await press(r, 'Workouts in both apps, 1 to choose');
  await press(r, 'Bring it over');
  for (const [why, choose] of [['Choose for each workout in both apps', 0], ['Choose for each day with food in both apps', 1]] as const) {
    assert.ok(text(r).includes(why));
    const chips = r.root.findAll((n) => n.props.label === 'Only Swole’s' && typeof n.props.onPress === 'function' && 'active' in n.props);
    assert.equal(chips.length, choose + 1);
    await act(async () => chips[choose]!.props.onPress());
  }
  assert.match(text(r), /Choose whether warm-ups count/);
  await press(r, 'Don’t count');
  await press(r, 'Bench press · Push o1');
  await press(r, 'Bench press · Push o2');
  assert.deepEqual(s.sent, []);
  await press(r, 'Bring it over');
  assert.deepEqual(s.sent, [{ what: 'POST /v1/swolegpt/save', body: { review: 'r1', overlaps: { [W]: 'swole' }, foodDays: { '2026-12-02': 'swole' }, offers: ['o2'], countAll: false } }]);
  assert.match(text(r), /You can leave this page/);
  s.at = { state: 'review', review, failure: 'It stopped before it was done, and nothing was changed. Try again.' };
  await again();
  assert.match(text(r), /nothing was changed\. Try again/);
});

test('a refused save says why', async (t) => {
  const { r, s } = await page(t, { state: 'review', review: { ...review, overlaps: [], foodDays: [], countsAll: true }, failure: null });
  s.refuse = new ApiError(409, 'Something in Swole changed since you looked. Look once more, then save.', 'conflict');
  await press(r, 'Bring it over');
  assert.match(text(r), /Look once more, then save/);
});

test('an account with nothing new offers no save', async (t) => {
  const { r, s } = await page(t, { state: 'review', review: { ...review, adds: NONE, overlaps: [], foodDays: [], offers: [], changed: [], left: [] }, failure: null });
  assert.match(text(r), /is in Swole already/);
  assert.equal(find(r, 'Bring it over'), undefined);
  await press(r, 'Done');
  assert.deepEqual(s.sent.map((x) => x.what), ['DELETE /v1/swolegpt']);
});

test('an account of which nothing can come over says what stays behind', async (t) => {
  const { r } = await page(t, { state: 'review', review: { ...review, adds: NONE, overlaps: [], foodDays: [], offers: [], changed: [] }, failure: null });
  assert.match(text(r), /Nothing more can come over/);
  await press(r, 'What stays behind, 7');
  assert.match(text(r), /Chats/);
});

test('meals that are gone are picked by them', async (t) => {
  const { r, s } = await page(t, { state: 'meals', missing: ['snacks'], slots: [{ id: S, name: 'Sehri' }] });
  await press(r, 'Continue');
  assert.match(text(r), /Choose a meal for Snacks/);
  assert.deepEqual(s.sent, []);
  await act(async () => r.root.findAll((n) => n.props.label === 'Snacks' && typeof n.props.onChange === 'function')[0]!.props.onChange(S));
  await press(r, 'Continue');
  assert.deepEqual(s.sent, [{ what: 'PUT /v1/swolegpt/meals', body: { meals: { snacks: S } } }]);
});

test('saved: what came over, and an undo that says when it can’t', async (t) => {
  const { r, s } = await page(t, { state: 'saved', adds: review.adds, savedAt: '2026-12-30T10:00:00.000Z', failure: null, timeZone: 'Asia/Kolkata', zones: [] });
  assert.match(text(r), /1,240/);
  s.refuse = new ApiError(409, 'Your workout of December 1 changed since.', 'conflict');
  await press(r, 'Undo the import');
  assert.match(text(r), /December 1 changed since/);
  s.refuse = null;
  await press(r, 'Undo the import');
  assert.match(text(r), /You can leave this page/);
});

test('taken off the list, what came over can be undone and nothing more brought over', async (t) => {
  const view: SwoleGptView = { state: 'saved', adds: review.adds, savedAt: '2026-12-30T10:00:00.000Z', failure: null, timeZone: 'Asia/Kolkata', zones: [] };
  const { r } = await page(t, view);
  assert.ok(find(r, 'Bring over what’s new'));
  await act(async () => r.update(<QueryClientProvider client={new QueryClient()}><Saved view={view} onAgain={null} /></QueryClientProvider>));
  assert.equal(find(r, 'Bring over what’s new'), undefined);
  assert.ok(find(r, 'Undo the import'));
});

test('records that can’t be read are named', async (t) => {
  const { r } = await page(t, { state: 'refused', problems: [{ path: 'workouts.3.title', message: 'It has no name' }], more: 4 });
  for (const said of ['It has no name', 'workouts.3.title', '4 more']) assert.ok(text(r).includes(said), said);
});

test('one rule for an exercise, whichever of its templates it came from', () => {
  assert.deepEqual(withOffer(review, ['o1'], 'o2'), ['o2']);
  assert.deepEqual(withOffer(review, ['o2'], 'o2'), []);
  assert.equal(unsettled({ ...review, overlaps: [], foodDays: [], countsAll: true }, NOTHING_CHOSEN), null);
});
