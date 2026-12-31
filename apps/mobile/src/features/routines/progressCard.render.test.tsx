/// <reference types="node" />
// A routine's card says how far it is in one line: its week when it has no end, all of it when it has one; what was missed only when
// something was; never a word where a number stands (ADR 0110).
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { resolveRoutine, routineOverview, routineSchema, type Routine } from '@swole/shared';
import { ProgressCard } from './ProgressCard';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const A = '00000000-0000-4000-8000-00000000000a';
const at = '2026-12-01T10:00:00.000Z';
/** Mon, Wed and Fri from Monday 7 Dec 2026. */
const routine = (over: Partial<Routine> = {}): Routine =>
  routineSchema.parse({ id: A, name: 'Three day', schedule: { kind: 'weekly', days: { mon: A, wed: A, fri: A } }, startDate: '2026-12-07', endDate: null, timeZone: 'Asia/Kolkata', createdAt: at, updatedAt: at, ...over });

async function card(t: TestContext, r: Routine, done: [number, string][], today: string) {
  let made!: ReactTestRenderer;
  await act(async () => void (made = create(<ProgressCard routine={r} overview={routineOverview(r, resolveRoutine(r, new Map(done), today), today)} today={today} />)));
  t.after(() => act(async () => made.unmount()));
  const says = made.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityRole === 'progressbar')[0]!.props.accessibilityLabel as string;
  const facts: string[] = [];
  const walk = (n: unknown): void => {
    if (typeof n === 'string') facts.push(n);
    else if (Array.isArray(n)) n.forEach(walk);
    else if (n && typeof n === 'object') walk((n as { children: unknown }).children);
  };
  walk(made.toJSON());
  // The digits' own columns left out: what they say is the label's.
  return { says, facts: facts.filter((x) => /[a-z]{3}/.test(x)) };
}

test('an open routine says this week and what was done in all', async (t) => {
  assert.deepEqual(await card(t, routine(), [[0, '2026-12-07'], [1, '2026-12-09']], '2026-12-11'), { says: 'This week, 2 of 3 done', facts: ['This week', 'Started 7 Dec', '2 in total'] });
  assert.deepEqual(await card(t, routine(), [], '2026-12-01'), { says: 'Next week, 0 of 3 done', facts: ['Next week', 'Starts 7 Dec', '0 in total'] });
});

test('one with an end says all of it, and what was missed when something was', async (t) => {
  assert.deepEqual(await card(t, routine({ endDate: '2026-12-20' }), [[0, '2026-12-07']], '2026-12-11'), { says: 'Workouts, 1 of 6 done', facts: ['Workouts', 'Started 7 Dec', '1 missed', 'Ends 20 Dec'] });
  assert.deepEqual((await card(t, routine({ endedAt: '2026-12-10T03:00:00.000Z' }), [[0, '2026-12-07']], '2026-12-12')).facts, ['Workouts', 'Started 7 Dec', '1 missed', 'Ended 10 Dec']);
});
