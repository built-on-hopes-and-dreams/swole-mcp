/// <reference types="node" />
// A lifestyle reminder's row in Profile, Lifestyle (X-11): off with no time field; turning it on
// starts at its default time; while on, a typed time saves when the field is left, a bad one says
// what it wants and saves nothing.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { REMINDERS } from '@swole/shared';
import { ReminderRow, type ReminderSetting } from './ReminderRow';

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

test('on: a typed time saves on leaving the field; a bad one says what it wants', async (t) => {
  const got: ReminderSetting[] = [];
  const r = await render(t, <ReminderRow kind="sleep_checkin" label="Morning check-in" setting={{ kind: 'sleep_checkin', enabled: true, localTime: '21:00' }} onChange={(n) => got.push(n)} />);
  assert.match(text(r), /Morning check-in time/);
  const field = () => r.root.findAll((n) => typeof n.props.onChangeText === 'function' && n.props.maxLength === 5)[0]!;
  await act(async () => field().props.onChangeText('25:00'));
  assert.match(text(r), /A time like 07:30/);
  await act(async () => field().props.onBlur?.({}));
  assert.equal(got.length, 0);
  await act(async () => field().props.onChangeText('20:30'));
  await act(async () => field().props.onBlur?.({}));
  assert.deepEqual(got, [{ kind: 'sleep_checkin', enabled: true, localTime: '20:30' }]);
});
