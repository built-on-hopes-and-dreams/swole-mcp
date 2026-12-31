// This week's board on Network and the week's line on a profile, rendered in Node in each state it can be in.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { LeaderboardResponse } from '@swole/shared';
import { SOCIAL_LIMITS, resolveUnits, weeklyTotals, type Workout } from '@swole/shared';
import { Standing } from './Standing';
import { WeekLine } from './WeekLine';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const render = async (t: TestContext, el: React.ReactElement) => {
  let r!: ReactTestRenderer;
  await act(async () => void (r = create(el)));
  t.after(() => act(async () => r.unmount()));
  return r;
};
const text = (r: ReactTestRenderer) => JSON.stringify(r.toJSON());

const row = (id: string, sessions: number, sets = sessions * 10): LeaderboardResponse['rows'][number] => ({
  user: { id, username: id, displayName: `${id} name`, avatarUrl: null, relationship: 'friends', requestId: null },
  sessions,
  sets,
  volumeKg: sets * 100,
});
const board = (rows: LeaderboardResponse['rows'], joined = true) => ({ weekStart: '2026-12-21T00:00:00.000Z', rows, joined });

test('the board: the first three on steps, you under them when you are further down', async (t) => {
  const five = await render(t, <Standing board={board([row('a', 5), row('b', 4), row('c', 3), row('d', 2), row('me', 1)])} userId="me" />);
  assert.match(text(five), /1\. a name, 5 workouts; 2\. b name, 4 workouts; 3\. c name, 3 workouts/);
  assert.match(text(five), /"5"[^]*"You"[^]*"1 workout"/);
  const led = await render(t, <Standing board={board([row('me', 5), row('b', 1)])} userId="me" />);
  assert.match(text(led), /1\. You, 5 workouts; 2\. b name, 1 workout"/);
  assert.doesNotMatch(text(led), /not on the board/);
});

test('the board: ties, only you, a week with no workouts, no one, and not on it yourself', async (t) => {
  assert.match(text(await render(t, <Standing board={board([row('a', 2), row('b', 2), row('c', 1)])} userId="c" />)), /1\. a name, 2 workouts; 1\. b name, 2 workouts; 3\. You/);
  assert.match(text(await render(t, <Standing board={board([row('me', 1)])} userId="me" />)), /1\. You, 1 workout/);
  assert.match(text(await render(t, <Standing board={board([row('a', 0), row('me', 0)])} userId="me" />)), /No workouts yet/);
  assert.match(text(await render(t, <Standing board={board([], false)} userId="me" />)), /No one on the board yet/);
  assert.match(text(await render(t, <Standing board={board([row('a', 2)], false)} userId="me" />)), /You're not on the board/);
});

test('the week on a profile is the one you are in, from the totals as the server makes them', async (t) => {
  const now = new Date();
  const set = { type: 'main', doneAt: now.toISOString(), values: { load: 20, reps: 12 } };
  const w = { startedAt: new Date(now.getTime() - 1000).toISOString(), endedAt: now.toISOString(), exercises: [{ sets: [set, set] }] } as unknown as Workout;
  const stats = weeklyTotals([w], now, -now.getTimezoneOffset(), SOCIAL_LIMITS.statsWeeks, new Set(['main']) as never);
  const line = async (at: Date) => text(await render(t, <WeekLine stats={stats} units={resolveUnits(null)} now={at} />));
  assert.match(await line(now), /This week: 1 workout · 2 sets · 480 kg/);
  assert.equal(await line(new Date(now.getTime() + 8 * 86_400_000)), 'null', "last week's totals are not this week's");
});
