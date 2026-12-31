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

test('a template opened from its own row takes and gives its days at once, and another picked there gets them all', async (t) => {
  const p = await plan(t, { mon: 'push', thu: 'push', fri: 'legs' });
  const s = await p.open(/^Push, /);
  await s.press(/^For, Thursday/);
  assert.deepEqual(p.week(), { mon: 'push', fri: 'legs' });
  await s.press(/^For, Friday, now Legs$/);
  assert.deepEqual(p.week(), { mon: 'push', fri: 'push' });
  assert.equal(s.all(/^For, Friday, now Push$/).length, 1, 'the sheet follows the form');
  await s.press(/^Pull/);
  assert.deepEqual(p.week(), { mon: 'pull', fri: 'pull' });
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

test('a template deleted while the sheet is open is no longer there to pick', async (t) => {
  let set!: (x: typeof few) => void;
  function Form() {
    const [now, put] = useState(few);
    set = put;
    return <WeekPlan week={{}} templates={now} onChange={() => {}} error={null} />;
  }
  let form!: ReactTestRenderer;
  let sheet!: ReactTestRenderer;
  await act(async () => void (form = create(<Form />)));
  await act(async () => form.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === 'Monday, Rest day')[0]!.props.onPress());
  await act(async () => void (sheet = create(<>{opened.sheets.at(-1)!()}</>)));
  t.after(() => act(async () => [form, sheet].forEach((r) => r.unmount())));
  const rows = () => sheet.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityRole === 'radio').map((n) => n.props.accessibilityLabel.split(',')[0]);
  assert.deepEqual(rows(), ['Rest day', 'Push', 'Pull', 'Legs']);
  await act(async () => set(few.slice(1)));
  assert.deepEqual(rows(), ['Rest day', 'Pull', 'Legs']);
});

test('a deleted template is named so and its days can be given to another', async (t) => {
  const p = await plan(t, { mon: 'gone', tue: 'push' });
  await (await p.open(/^Deleted template, /)).press(/^Pull/);
  assert.deepEqual(p.week(), { mon: 'pull', tue: 'push' });
});
