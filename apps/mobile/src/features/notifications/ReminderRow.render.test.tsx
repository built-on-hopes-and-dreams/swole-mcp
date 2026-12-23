/// <reference types="node" />
// A lifestyle reminder's row in Profile, Lifestyle (X-11): off with no time field; turning it on
// starts at its default time; while on, a time picked saves at once; with no time to start from, it comes
// on when one is picked.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { REMINDERS } from '@swole/shared';
import { MealReminderRow, ReminderRow, type ReminderSetting } from './ReminderRow';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const render = async (t: TestContext, el: React.ReactElement) => {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(el);
  });
  t.after(() => act(async () => r.unmount()));
  return r;
};
const text = (r: ReactTestRenderer) => JSON.stringify(r.toJSON());

test('off: no time; turning on starts at the default time', async (t) => {
  const got: ReminderSetting[] = [];
  const r = await render(t, <ReminderRow kind="weigh_in" label="Weigh-in" setting={undefined} onChange={(n) => got.push(n)} />);
  assert.doesNotMatch(text(r), /Weigh-in time/);
  await act(async () => r.root.findAll((n) => typeof n.props.onPress === 'function')[0]!.props.onPress());
  assert.deepEqual(got, [{ kind: 'weigh_in', enabled: true, localTime: REMINDERS.defaultTimes.weigh_in }]);
});

const field = (r: ReactTestRenderer) => r.root.findAll((n) => (n.type as unknown) === 'TimeField')[0]!;

test('on: a time picked saves at once', async (t) => {
  const got: ReminderSetting[] = [];
  const r = await render(t, <ReminderRow kind="sleep_checkin" label="Morning check-in" setting={{ kind: 'sleep_checkin', enabled: true, localTime: '21:00' }} onChange={(n) => got.push(n)} />);
  assert.equal(field(r).props.label, 'Morning check-in time');
  assert.equal(field(r).props.value, '21:00');
  await act(async () => field(r).props.onChange('20:30'));
  assert.deepEqual(got, [{ kind: 'sleep_checkin', enabled: true, localTime: '20:30' }]);
});

test('a meal with no usual time: turning it on asks for one, and picking it turns it on', async (t) => {
  const got: (string | null)[] = [];
  const r = await render(t, <MealReminderRow slot={{ id: 's', name: 'Snack', usualTime: null, reminderTime: null }} onChange={(x) => got.push(x)} />);
  await act(async () => r.root.findAll((n) => typeof n.props.onPress === 'function')[0]!.props.onPress());
  assert.deepEqual(got, []);
  assert.equal(field(r).props.value, '');
  await act(async () => field(r).props.onChange('17:00'));
  assert.deepEqual(got, ['17:00']);
});
