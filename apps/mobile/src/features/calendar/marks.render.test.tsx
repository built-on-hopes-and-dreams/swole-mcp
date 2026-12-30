/// <reference types="node" />
// The dashboard calendar's lifestyle marks (lifestyle X-4) from the phone's own store: food logged
// against a day marked complete, sleep by the day it ends, a weigh-in; days with none have no mark;
// the month redraws live when a mark's table changes (an agent's log syncing in), and each day's
// label says its marks in words.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { Routine } from '@swole/shared';
import { scope } from '../../../test/stubs/user-scope';
import { lifestyleEngine } from '../../../test/lifestyle-kit';
import { createLiveMarks } from '../../data/marks';
import { MonthPage } from './MonthPage';
import { dayMarks, marksText } from './marks';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = new Date('2026-12-20T06:00:00.000Z');

async function aPhone() {
  let now = NOW;
  const { engine } = lifestyleEngine({ now: () => now });
  await engine.run('log_food', { at: '2026-12-18T13:00:00.000+05:30', items: [{ quick: { label: 'Lunch', values: { energy_j: 2_000_000 } } }] });
  await engine.run('log_food', { at: '2026-12-19T13:00:00.000+05:30', items: [{ quick: { label: 'Lunch', values: { energy_j: 2_000_000 } } }] });
  now = new Date('2026-12-19T15:00:00.000Z');
  await engine.run('set_day_status', { day: '2026-12-19', utcOffsetMin: 330, complete: true });
  now = NOW;
  await engine.run('log_sleep', { startAt: '2026-12-18T23:30:00.000+05:30', endAt: '2026-12-19T06:30:00.000+05:30' });
  await engine.run('log_weight', { massKg: 80, at: '2026-12-20T07:00:00.000+05:30', method: 'manual', note: '' });
  return engine;
}

test('marks by day: food logged or complete, sleep on the day it ends, a weigh-in; none for an empty day', async () => {
  const engine = await aPhone();
  const m = dayMarks(engine, '2026-11-30', '2027-01-10');
  assert.deepEqual(m.get('2026-12-18'), { food: 'logged', sleep: false, weighIn: false });
  assert.deepEqual(m.get('2026-12-19'), { food: 'complete', sleep: true, weighIn: false });
  assert.deepEqual(m.get('2026-12-20'), { food: null, sleep: false, weighIn: true });
  assert.equal(m.has('2026-12-17'), false);
  assert.equal(dayMarks(engine, '2026-12-01', '2026-12-18').has('2026-12-19'), false, 'only the days asked for');
  assert.equal(marksText(m.get('2026-12-19')), 'food day complete, sleep');
  assert.equal(marksText(undefined), null);
});

const render = async (t: TestContext, el: React.ReactElement) => {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(el);
  });
  t.after(() => act(async () => r.unmount()));
  return r;
};
const labelOf = (r: ReactTestRenderer, day: string) => r.root.findAll((n) => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.includes(day))[0]?.props.accessibilityLabel as string;

test('the month page says each day’s marks and redraws when a weigh-in arrives', async (t) => {
  const engine = await aPhone();
  scope.engine = engine;
  scope.marks = createLiveMarks({ versionOf: () => null });
  const r = await render(t, <MonthPage month="2026-12" tz="Asia/Kolkata" today="2026-12-20" selected="2026-12-20" onSelect={() => {}} />);
  assert.match(labelOf(r, 'December 19'), /no workout, food day complete, sleep$/);
  assert.match(labelOf(r, 'December 18'), /no workout, food logged$/);
  assert.match(labelOf(r, 'December 17'), /no workout$/);
  assert.match(JSON.stringify(r.toJSON()), /Trained.*Planned.*Food.*Sleep.*Weigh-in/, 'the key under the month');
  await act(async () => {
    await engine.run('log_weight', { massKg: 80.2, at: '2026-12-17T07:00:00.000+05:30', method: 'manual', note: '' });
  });
  assert.match(labelOf(r, 'December 17'), /no workout, weigh-in$/);
});

test('a planned workout is outlined and can be opened ahead of its day; a day to come with nothing on it can not', async (t) => {
  scope.engine = await aPhone();
  scope.marks = createLiveMarks({ versionOf: () => null });
  const plan = (date: string, status: 'missed' | 'upcoming') => [date, [{ date, status, templateId: 'x', occurrence: 1, routine: {} as Routine }]] as const;
  const r = await render(t, <MonthPage month="2026-12" tz="Asia/Kolkata" today="2026-12-20" selected="2026-12-20" onSelect={() => {}} planned={new Map([plan('2026-12-15', 'missed'), plan('2026-12-22', 'upcoming')])} />);
  const cell = (day: string) => r.root.findAll((n) => typeof n.type === 'string' && String(n.props.accessibilityLabel ?? '').includes(day))[0]!;
  assert.match(labelOf(r, 'December 22'), /workout planned$/);
  assert.equal(cell('December 22').props.accessibilityState.disabled, false);
  assert.equal(JSON.stringify(r.toJSON()).split('"dashed"').length - 1, 2, 'the day, and what it means in the key');
  assert.equal(cell('December 23').props.accessibilityState.disabled, true);
  assert.doesNotMatch(labelOf(r, 'December 15'), /planned/, 'a missed one is no longer to come');
});
