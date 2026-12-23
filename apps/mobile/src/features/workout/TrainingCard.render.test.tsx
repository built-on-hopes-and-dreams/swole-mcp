/// <reference types="node" />
// Home's stats card (ADR 0067): four parts with their icons, three day choices, plus in green and minus in red.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { resolveUnits } from '@swole/shared';
import { TrainingCard } from './TrainingCard';
import type { Totals, WindowDays } from './window';
import { volt } from '../../theme/volt';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const totals: Totals = { workouts: 4, volumeKg: 12450, durationMs: 13_500_000, distanceM: 5200 };

async function card(t: TestContext, change: Totals | null, onDays: (d: WindowDays) => void = () => {}) {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(<TrainingCard days={7} onDays={onDays} window={{ totals, change, shortSince: null, work: new Map() }} units={resolveUnits({ system: 'metric', custom: {} })} />);
  });
  t.after(() => act(async () => r.unmount()));
  const says = (label: RegExp) => r.root.findAll((n) => typeof n.type === 'string' && label.test(String(n.props.accessibilityLabel ?? '')));
  return { r, says, text: JSON.stringify(r.toJSON()) };
}

test('four stats, each with how it moved, in green or red', async (t) => {
  const { says, text } = await card(t, { workouts: 1, volumeKg: -1240, durationMs: 0, distanceM: 5200 });
  assert.equal(says(/^Workouts, 4, up 1 on the 7 days before$/).length, 1);
  assert.equal(says(/^Volume, 12,450 kg, down 1,240 kg on the 7 days before$/).length, 1);
  assert.equal(says(/^Duration, 3 h 45 min, no change on the 7 days before$/).length, 1);
  assert.equal(says(/^Distance, 5.2 km, up 5.2 km/).length, 1);
  assert.ok(text.includes('"+1"') && text.includes('"−1,240 kg"') && text.includes('No change'));
  assert.ok(text.includes(volt.colors.done) && text.includes(volt.colors.danger));
});

test('three choices, the open one marked; another tells the screen, the same one does nothing', async (t) => {
  const picked: WindowDays[] = [];
  const { says } = await card(t, null, (d) => picked.push(d));
  const choices = says(/^Last \d+ days$/);
  assert.deepEqual(choices.map((c) => c.props.accessibilityState.checked), [true, false, false]);
  await act(async () => choices.forEach((c) => c.props.onPress()));
  assert.deepEqual(picked, [14, 30]);
});

test('with nothing before, no trend is shown and the card says why', async (t) => {
  const { says, text } = await card(t, null);
  assert.equal(says(/^Workouts, 4$/).length, 1);
  assert.ok(!/No change|[+−]\d/.test(text));
  assert.match(text, /Trends show once you have trained for more than 7 days/);
});
