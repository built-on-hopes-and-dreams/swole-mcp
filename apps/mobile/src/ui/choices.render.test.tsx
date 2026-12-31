/// <reference types="node" />
// Choices made on a line: the selector tells a tap once and never for what is chosen already, and the step slider has no answer until it is touched.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Segmented } from './Segmented';
import { StepSlider } from './StepSlider';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const render = async (t: TestContext, el: React.ReactElement) => {
  let r!: ReactTestRenderer;
  await act(async () => void (r = create(el)));
  t.after(() => act(async () => r.unmount()));
  return r;
};

test('the selector says which is chosen and tells each new choice once', async (t) => {
  const told: number[] = [];
  const r = await render(t, <Segmented label="Days shown" options={[7, 14, 30].map((d) => ({ value: d, label: `${d} days` }))} value={7} onChange={(d) => told.push(d)} />);
  const radios = r.root.findAll((n) => n.props.accessibilityRole === 'radio' && typeof n.type === 'string');
  assert.deepEqual(radios.map((n) => n.props.accessibilityState.checked), [true, false, false]);
  for (const n of radios) await act(async () => n.props.onPress());
  assert.deepEqual(told, [14, 30]);
});

test('the step slider: not set until touched, then the step tapped, or one further by a screen reader', async (t) => {
  const told: number[] = [];
  const words = ['Exhausted', 'Tired', 'OK', 'Rested', 'Fresh'];
  const el = (value: number | null) => <StepSlider label="How rested" words={words} value={value} onChange={(i) => told.push(i)} />;
  const r = await render(t, el(null));
  const line = () => r.root.findAll((n) => n.props.accessibilityRole === 'adjustable' && typeof n.type === 'string')[0]!;
  assert.equal(line().props.accessibilityValue.text, 'Not set');
  assert.deepEqual(told, [], 'leaving it alone answers nothing');
  await act(async () => line().props.onLayout({ nativeEvent: { layout: { width: 328 } } }));
  await act(async () => line().props.onPress({ nativeEvent: { locationX: 328 * 0.75 } }));
  await act(async () => r.update(el(3)));
  assert.equal(line().props.accessibilityValue.text, 'Rested');
  await act(async () => line().props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
  assert.deepEqual(told, [3, 4]);
});
