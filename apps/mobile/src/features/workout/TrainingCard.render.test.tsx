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

const totals: Totals = { workouts: 4, volumeKg: 12450, durationMs: 13_500_000, distanceM: 5200, sets: 60 };

async function card(t: TestContext, change: Totals | null, onDays: (d: WindowDays) => void = () => {}, own: Partial<Totals> = {}) {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(<TrainingCard days={7} onDays={onDays} window={{ totals: { ...totals, ...own }, change, work: new Map() }} units={resolveUnits({ system: 'metric', custom: {} })} />);
  });
  t.after(() => act(async () => r.unmount()));
  const says = (label: RegExp) => r.root.findAll((n) => typeof n.type === 'string' && label.test(String(n.props.accessibilityLabel ?? '')));
  return { r, says, text: JSON.stringify(r.toJSON()) };
}

test('four stats, each with how it moved, in green or red', async (t) => {
  const { says, text } = await card(t, { workouts: 1, volumeKg: -1240, durationMs: 0, distanceM: 5200, sets: 4 });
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

test('with nothing before, no trend is shown, and nothing is explained', async (t) => {
  const { says, text } = await card(t, null);
  assert.ok(says(/^Workouts, 4$/).length > 0);
  assert.ok(!/No change|[+−]\d/.test(text));
  assert.ok(!/Trends|Compared/.test(text));
});

test('where nothing went a distance the last number is the sets, and a distance before it still says how it moved', async (t) => {
  const none = await card(t, null, undefined, { distanceM: 0 });
  assert.deepEqual([none.says(/^Sets, 60$/).length > 0, none.says(/^Distance/).length], [true, 0]);
  const before = await card(t, { ...totals, distanceM: -5200 }, undefined, { distanceM: 0 });
  assert.equal(before.says(/^Distance, 0 km, down 5.2 km/).length, 1);
});

test('the two long numbers stand on top', async (t) => {
  const { text } = await card(t, null);
  const at = ['Duration', 'Volume', 'Workouts', 'Distance'].map((name) => text.indexOf(`"${name}"`));
  assert.ok(at[0]! > 0);
  assert.deepEqual(at, [...at].sort((a, b) => a - b));
});

test('the left numbers end at the middle line and the right ones start there', async (t) => {
  const { says } = await card(t, null);
  const side = (label: RegExp) => says(label)[0]!.props.style.alignItems;
  assert.deepEqual([side(/^Duration/), side(/^Volume/), side(/^Workouts/), side(/^Distance/)], ['flex-end', 'flex-start', 'flex-end', 'flex-start']);
});
