/// <reference types="node" />
import { afterEach, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { useState } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { opened } from '../../../test/stubs/dialog';
import { WeekPlan } from './WeekPlan';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Week = Parameters<typeof WeekPlan>[0]['week'];
const named = (...names: string[]) => names.map((name) => ({ id: name.toLowerCase(), name, exercises: [] }));
const few = named('Push', 'Pull', 'Legs');
const many = named(...Array.from({ length: 100 }, (_, i) => `Template ${i + 1}`));
afterEach(() => void (opened.sheets.length = 0));

async function plan(t: TestContext, first: Week, templates = few) {
  let week = first;
  function Form() {
    const [now, set] = useState(first);
    week = now;
    return <WeekPlan week={now} templates={templates} onChange={set} error={null} />;
  }
  const made: ReactTestRenderer[] = [];
  const show = async (what: React.ReactElement) => {
    let r!: ReactTestRenderer;
    await act(async () => void (r = create(what)));
    made.push(r);
    const all = (label: RegExp) => r.root.findAll((n) => typeof n.type === 'string' && typeof n.props.onPress === 'function' && label.test(n.props.accessibilityLabel ?? ''));
    return { r, all, press: (label: RegExp) => act(async () => all(label)[0]!.props.onPress()) };
  };
  t.after(() => act(async () => made.forEach((r) => r.unmount())));
  const form = await show(<Form />);
  return {
    form,
    week: () => week,
    /** Taps what opens the sheet, and hands over the sheet. */
    open: async (label: RegExp) => {
      await form.press(label);
      return show(<>{opened.sheets.at(-1)!()}</>);
    },
  };
}

test('the form is a week and what is in it, however many templates there are', async (t) => {
  const p = await plan(t, { mon: 'template 7', thu: 'template 7', sat: 'template 99' }, many);
  assert.equal(p.form.all(/day, /).length, 7);
  assert.equal(p.form.all(/^Template /).length, 2);
  assert.equal(p.form.all(/^Template 7, Mon, Thu$/).length, 1);
});

test('one tap on a day and one on a template gives it that day, and Rest day takes it back', async (t) => {
  const p = await plan(t, {});
  await (await p.open(/^Monday, Rest day$/)).press(/^Push/);
  assert.deepEqual(p.week(), { mon: 'push' });
  await (await p.open(/^Monday, Push$/)).press(/^Rest day$/);
  assert.deepEqual(p.week(), {});
});

test('several days are lit in the sheet and get the template together', async (t) => {
  const p = await plan(t, { fri: 'legs' });
  const s = await p.open(/^Monday/);
  await s.press(/^For, Thursday/);
  await s.press(/^For, Friday, now Legs$/);
  await s.press(/^Push/);
  assert.deepEqual(p.week(), { mon: 'push', thu: 'push', fri: 'push' });
});

test('a template opened from its own row is moved, or done on the days left lit', async (t) => {
  const p = await plan(t, { mon: 'push', thu: 'push', fri: 'legs' });
  const less = await p.open(/^Push, /);
  await less.press(/^For, Thursday/);
  await less.press(/^Push/);
  assert.deepEqual(p.week(), { mon: 'push', fri: 'legs' });
  await (await p.open(/^Legs, /)).press(/^Pull/);
  assert.deepEqual(p.week(), { mon: 'push', fri: 'pull' });
});

test('the last lit day stays lit, so there is always a day to pick for', async (t) => {
  const p = await plan(t, {});
  const s = await p.open(/^Monday/);
  await s.press(/^For, Monday/);
  await s.press(/^Pull/);
  assert.deepEqual(p.week(), { mon: 'pull' });
});

test('many templates can be searched by any words of their name', async (t) => {
  const p = await plan(t, {}, many);
  const s = await p.open(/^Monday/);
  const box = s.r.root.findAll((n) => n.props.accessibilityLabel === 'Search templates' && n.props.onChangeText)[0]!;
  await act(async () => box.props.onChangeText('42 temp'));
  assert.equal(s.all(/^Template /).length, 1);
  assert.equal(s.all(/^Rest day$/).length, 0);
  await s.press(/^Template 42/);
  assert.deepEqual(p.week(), { mon: 'template 42' });
});

test('a deleted template is named so and its days can be given to another', async (t) => {
  const p = await plan(t, { mon: 'gone', tue: 'push' });
  await (await p.open(/^Deleted template, /)).press(/^Pull/);
  assert.deepEqual(p.week(), { mon: 'pull', tue: 'push' });
});
