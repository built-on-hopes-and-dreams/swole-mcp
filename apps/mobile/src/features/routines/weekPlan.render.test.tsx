/// <reference types="node" />
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { useState } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { PickerHost } from '../../ui/picker/PickerHost';
import { WeekPlan } from './WeekPlan';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const templates = ['Push', 'Pull', 'Legs', 'Arms', 'Core'].map((name) => ({ id: name.toLowerCase(), name }));

async function plan(t: TestContext, first: Record<string, string>) {
  let r!: ReactTestRenderer;
  let week = first;
  function Form() {
    const [now, set] = useState(first);
    week = now;
    return <WeekPlan week={now} templates={templates} onChange={(w) => set(w as Record<string, string>)} error={null} />;
  }
  await act(async () => {
    r = create(
      <PickerHost>
        <Form />
      </PickerHost>,
    );
  });
  t.after(() => act(async () => r.unmount()));
  const days = (label: RegExp) => r.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityRole === 'switch' && label.test(n.props.accessibilityLabel));
  return { days, week: () => week, press: (label: RegExp) => act(async () => days(label)[0]!.props.onPress()) };
}

test('of many templates only those in use have a row, and one keeps it while its days are moved', async (t) => {
  const p = await plan(t, { mon: 'push', fri: 'legs' });
  assert.equal(p.days(/^Push, /).length, 7);
  assert.equal(p.days(/^Pull, /).length, 0);
  await p.press(/^Legs, Friday/);
  assert.deepEqual(p.week(), { mon: 'push' });
  await p.press(/^Legs, Thursday/);
  assert.deepEqual(p.week(), { mon: 'push', thu: 'legs' });
  assert.equal(p.days(/^Legs, Monday, now Push$/).length, 1, 'whose day it is, is said');
  await p.press(/^Legs, Monday/);
  assert.deepEqual(p.week(), { mon: 'legs', thu: 'legs' });
  assert.equal(p.days(/^Push, /).length, 7);
});

test('a deleted template only gives its days back', async (t) => {
  const p = await plan(t, { mon: 'gone', tue: 'push' });
  const off = p.days(/^Deleted template, /).map((d) => d.props.accessibilityState.disabled);
  assert.deepEqual(off, [false, true, true, true, true, true, true]);
});
