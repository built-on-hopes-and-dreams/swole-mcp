/// <reference types="node" />
// Every target, size and reminder is changed on the page of what it is about (ADR 0109), by the same command as before, and what was set
// before is what stands there.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { scope } from '../../../test/stubs/user-scope';
import { lifestyleEngine } from '../../../test/lifestyle-kit';
import { DietBasis } from '../diet/DietBasis';
import { LifestyleReminder } from '../notifications/LifestyleReminder';
import { PickerHost } from '../../ui/picker/PickerHost';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function draw(t: TestContext, el: React.ReactElement) {
  let r!: ReactTestRenderer;
  await act(async () => void (r = create(<PickerHost>{el}</PickerHost>)));
  await act(async () => void (await scope.engine!.settled()));
  t.after(() => act(async () => r.unmount()));
  const press = async (label: RegExp) => {
    const n = r.root.findAll((x) => typeof x.type === 'string' && typeof x.props.onPress === 'function' && label.test(String(x.props.accessibilityLabel ?? '')))[0];
    assert.ok(n, `${label}`);
    await act(async () => n.props.onPress());
    await act(async () => void (await scope.engine!.settled()));
  };
  return { r, press, text: () => JSON.stringify(r.toJSON()) };
}
const settings = async () => (await scope.engine!.query('get_day', { day: '2026-12-31' }), scope.engine!.read('lifestyle_settings', {})[0]!);
const reminders = () => scope.engine!.read('reminder_settings', {}).map((x) => [x.kind, !!x.enabled, String(x.local_time ?? '').slice(0, 5)]).sort();

test('a reminder set before stands at its new place, and changing another leaves it', async (t) => {
  scope.engine = lifestyleEngine().engine;
  await scope.engine.run('update_lifestyle_settings', { reminders: [{ kind: 'weigh_in', enabled: true, localTime: '06:45' }], sleepNeedS: 27_000, stepTarget: 9000 });
  const weigh = await draw(t, <LifestyleReminder kind="weigh_in" />);
  assert.match(weigh.text(), /Weigh-in reminder/);
  const stack = await draw(t, <LifestyleReminder kind="daily_stack" />);
  await stack.press(/^Daily stack reminder/);
  const now = reminders();
  assert.ok(now.some(([k, on, at]) => k === 'weigh_in' && on && at === '06:45'), JSON.stringify(now));
  assert.ok(now.some(([k, on]) => k === 'daily_stack' && on), JSON.stringify(now));
});

test('Targets holds the diet and its references; what they were set to stands on their lines', async (t) => {
  scope.engine = lifestyleEngine().engine;
  await scope.engine.run('update_lifestyle_settings', { dietType: 'eggetarian', referenceSet: 'eu_drv', workoutMakesTrainingDay: false, sleepNeedS: 27_000 });
  const { press, text } = await draw(t, <DietBasis />);
  assert.match(text(), /Eggetarian/);
  assert.match(text(), /EU DRV/);
  await press(/^Your diet/);
  await press(/^Workout marks a training day/);
  const s = await settings();
  assert.deepEqual([!!s.workout_makes_training_day, s.diet_type, s.reference_set, Number(s.sleep_need_s)], [true, 'eggetarian', 'eu_drv', 27_000], 'only what was changed changed');
});
