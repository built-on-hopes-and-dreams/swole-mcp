/// <reference types="node" />
// The body and sleep screens' parts rendered in Node from real reads (list_body and list_sleep on the
// phone's engine): the Body card with its due line and hide numbers; the trend panel's rate with its
// range, and hide numbers dropping the chart and weights; body fat with lean and fat mass from the
// same day's weigh-in and the Navy estimate's Save; measurements with their change; an agent's edit
// lighting a weigh-in row; the Sleep card's Check in and Log sleep; a manual night's figures with no
// stage tiles; sleep over time in plain words; automatic tags with their rule.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { SLEEP, resolveUnits, type CommandOutput } from '@swole/shared';
import { scope } from '../../../test/stubs/user-scope';
import { lifestyleEngine } from '../../../test/lifestyle-kit';
import { createLiveMarks } from '../../data/marks';
import { BodyFatPanel, MeasurementsPanel, TrendPanel, WeighInList } from '../body/BodyParts';
import { seriesKey } from '../body/format';
import { latestReadings, roundSeries } from '../body/rounds';
import { NightFigures, Nights, NightTags, OverTime } from '../sleep/SleepParts';
import { nightsOf } from '../sleep/types';
import { BodyCard, SleepCard, StepsLine } from './cards';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = new Date('2026-12-20T06:00:00.000Z');
const DAY = '2026-12-20';
const FROM = '2026-11-23';
const units = resolveUnits({ system: 'metric', custom: {} });
const text = (r: ReactTestRenderer) => JSON.stringify(r.toJSON());
const noop = () => {};
const dayBefore = (n: number) => new Date(Date.parse(`${DAY}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

async function aBody() {
  const t = lifestyleEngine({ now: () => NOW, sex: 'male', statureM: 1.78 });
  const { engine } = t;
  for (let i = 13; i >= 0; i--) await engine.run('log_weight', { massKg: 80 - (13 - i) * 0.07, at: `${dayBefore(i)}T07:00:00.000+05:30`, method: 'manual', note: '' });
  await engine.run('log_body_fat', { fraction: 0.2, method: 'bia', at: `${DAY}T07:05:00.000+05:30`, note: '' });
  await engine.run('log_measurements', { readings: [{ kind: 'neck', value: 0.39 }, { kind: 'waist_navel', value: 0.87 }], at: `${dayBefore(7)}T07:10:00.000+05:30`, note: '' });
  await engine.run('log_measurements', { readings: [{ kind: 'neck', value: 0.39 }, { kind: 'waist_navel', value: 0.86 }], at: `${DAY}T07:10:00.000+05:30`, note: '' });
  const body = (await engine.query('list_body', { fromDay: FROM, toDay: DAY })).output as CommandOutput<'list_body'>;
  scope.engine = engine;
  scope.marks = createLiveMarks({ versionOf: (root, id) => (engine.read(root, { id }, [], 1)[0]?.version as number | undefined)?.toString() ?? null });
  return { engine, body };
}

const render = async (t: TestContext, el: React.ReactElement) => {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(el);
  });
  t.after(() => act(async () => r.unmount()));
  return r;
};

test('Body card: the latest weight, the trend and rate, the due line; hide numbers keeps only the direction', async (t) => {
  const { body } = await aBody();
  let r = await render(t, <BodyCard body={body} units={units} hide={false} due="Next measurements in 4 days" onOpen={noop} onWeighIn={noop} />);
  let s = text(r);
  assert.match(s, /Latest weight 79\.1 kg, \w/, 'the latest weigh-in and its day');
  assert.match(s, /trend 79\.\d kg/);
  assert.match(s, /a week/);
  assert.match(s, /Next measurements in 4 days/);
  assert.match(s, /Weigh in/);
  r = await render(t, <BodyCard body={body} units={units} hide due={null} onOpen={noop} onWeighIn={noop} />);
  s = text(r);
  assert.doesNotMatch(s, /\d kg/);
  assert.match(s, /trend down/);
});

test('trend panel: the rate with its range and window; hide numbers drops the chart and every weight', async (t) => {
  const { body } = await aBody();
  const props = { body, units, width: 360, from: FROM, to: DAY, cycleDays: [dayBefore(3)], phase: { from: dayBefore(10), phase: 'cut' }, rateWindow: 14 as const, onRateWindow: noop };
  let s = text(await render(t, <TrendPanel {...props} hide={false} />));
  assert.match(s, /"A week"/);
  assert.match(s, /"−0\.\d kg"/);
  assert.match(s, /Since cut/);
  assert.match(s, /"Path"/, 'the smoothed line');
  // A phase that began before the range: the change shown is the range's, and it says so.
  s = text(await render(t, <TrendPanel {...props} phase={{ from: '2026-01-01', phase: 'cut' }} hide={false} />));
  assert.match(s, /In range/);
  assert.doesNotMatch(s, /Since cut/);
  s = text(await render(t, <TrendPanel {...props} hide />));
  assert.doesNotMatch(s, /"Path"/);
  assert.doesNotMatch(s, /\d kg/);
  assert.match(s, /losing/);
});

test('body fat: the reading by its method, lean and fat mass from the same day, the Navy estimate to save', async (t) => {
  const { body } = await aBody();
  let saved: number | null = null;
  const r = await render(t, <BodyFatPanel body={body} units={units} hide={false} width={360} from={FROM} to={DAY} onOpen={noop} onSaveEstimate={(f) => (saved = f)} />);
  const s = text(r);
  assert.match(s, /BIA/);
  assert.match(s, /20%/);
  assert.match(s, /Lean mass/);
  assert.match(s, /63\.\d kg/, 'lean = 79.1 × 0.8');
  assert.match(s, /US Navy estimate/);
  const save = r.root.findAll((n) => n.props.accessibilityLabel === 'Save the estimate' && typeof n.props.onPress === 'function')[0]!;
  await act(async () => save.props.onPress());
  assert.ok(saved && saved > 0.1);
  const hidden = text(await render(t, <BodyFatPanel body={body} units={units} hide width={360} from={FROM} to={DAY} onOpen={noop} onSaveEstimate={noop} />));
  assert.doesNotMatch(hidden, /20%|\d kg/);
});

test('measurements: weight, height and the latest of each tracked site and its change; an agent editing a weigh-in lights its row', async (t) => {
  const { engine, body } = await aBody();
  const series = roundSeries([{ kind: 'waist_navel', side: 'none', pose: 'none' }, { kind: 'hips', side: 'none', pose: 'none' }], false);
  const latest = new Map(series.map((x) => [seriesKey(x), latestReadings(engine, x, DAY)]));
  const s = text(await render(t, <MeasurementsPanel series={series} latest={latest} range={[]} units={units} hide={false} due={null} onOpen={() => undefined} />));
  assert.match(s, /Waist at navel/);
  assert.match(s, /86 cm/);
  assert.match(s, /−1 cm/);
  assert.match(s, /Hips/);
  assert.match(s, /Height.*178 cm/s);
  assert.match(s, /Weight.*kg/s);
  const quiet = text(await render(t, <MeasurementsPanel series={series} latest={latest} range={[]} units={units} hide due={null} onOpen={() => undefined} />));
  assert.doesNotMatch(quiet, /\d kg/, 'hide numbers hides the weight here too');
  const w = body.weighIns[body.weighIns.length - 1]!;
  const r = await render(t, <WeighInList onAll={() => {}} body={body} units={units} hide={false} limit={3} onOpen={noop} />);
  await act(async () => scope.marks!.hint({ by: 'Claude', docs: [{ entity: 'body_measurements', id: w.id, base: String(engine.read('body_measurements', { id: w.id }, [], 1)[0]!.version) }] }));
  assert.match(text(r), /Claude is editing/);
});

test('Body card: with the first weigh-ins there is no trend beside the weight, which would read as a second one', async (t) => {
  const { body } = await aBody();
  const s = text(await render(t, <BodyCard body={{ ...body, rate: null }} units={units} hide={false} due={null} onOpen={noop} onWeighIn={noop} />));
  assert.doesNotMatch(s, /trend/);
});

async function aNight() {
  const t = lifestyleEngine({ now: () => NOW });
  const { engine } = t;
  await engine.run('log_food', { at: '2026-12-19T22:30:00.000+05:30', items: [{ quick: { label: 'Late dinner', values: { energy_j: 2_000_000 } } }] });
  await engine.run('log_sleep', { startAt: '2026-12-19T23:40:00.000+05:30', endAt: '2026-12-20T07:10:00.000+05:30', inBedAt: '2026-12-19T23:15:00.000+05:30', outOfBedAt: '2026-12-20T07:30:00.000+05:30' });
  await engine.run('update_lifestyle_settings', { sleepNeedS: 8 * 3600, workDays: [1, 2, 3, 4, 5] });
  const sleep = (await engine.query('list_sleep', { fromDay: DAY, toDay: DAY })).output as CommandOutput<'list_sleep'>;
  scope.engine = engine;
  scope.marks = createLiveMarks({ versionOf: () => null });
  return { engine, sleep };
}

test('Sleep card: the day total "up to" for a manual night without minutes awake, Check in until done', async (t) => {
  const { sleep } = await aNight();
  let s = text(await render(t, <SleepCard sleep={sleep} checkedIn={false} onOpen={noop} onCheckIn={noop} onLog={noop} />));
  assert.match(s, /up to 7 h 30 min/);
  assert.match(s, /Check in/);
  assert.doesNotMatch(s, /Log sleep/);
  s = text(await render(t, <SleepCard sleep={{ ...sleep, nights: [], days: [] }} checkedIn onOpen={noop} onCheckIn={noop} onLog={noop} />));
  assert.match(s, /No sleep recorded/);
  assert.match(s, /Log sleep/);
  assert.doesNotMatch(s, /Check in/);
});

test('a manual night shows the figures it has and no stage tiles; a tap asks for the definition', async (t) => {
  const { sleep } = await aNight();
  const main = nightsOf(sleep)[0]!;
  const picked: string[] = [];
  const r = await render(t, <NightFigures metrics={main.metrics} day={sleep.days[0]!} needS={sleep.needS} onPick={(id) => picked.push(id)} />);
  const s = text(r);
  for (const label of ['Total sleep', 'Time in bed', 'Time to fall asleep', 'Efficiency', 'Fell asleep', 'Woke up', 'Midpoint']) assert.match(s, new RegExp(label));
  for (const label of ['"Deep"', '"REM"', '"Light"', 'Awakenings']) assert.doesNotMatch(s, new RegExp(label), `${label} is absent, not zero`);
  await act(async () => r.root.findAll((n) => n.props.accessibilityHint && typeof n.props.onPress === 'function')[0]!.props.onPress());
  assert.deepEqual(picked, ['totalSleep']);
  assert.equal(s.match(/7 h 30 min/g)?.length, 1, 'the total is said once');
  assert.match(s, /of 8 h 00 min/);
});

test('over time: averages, need and debt; a figure with nothing yet is a dash or left out', async (t) => {
  const { sleep } = await aNight();
  const s = text(await render(t, <OverTime sleep={sleep} />));
  assert.match(s, /7-day average/);
  assert.match(s, /Need.*8 h 00 min/s);
  assert.match(s, /Debt.*30 min/s);
  assert.doesNotMatch(s, /Recovery signals|What affects your sleep/);
});

test('over time words its windows from SLEEP: another window names its average', async (t) => {
  const { sleep } = await aNight();
  const k = SLEEP as unknown as Record<string, unknown>;
  const was = { averageWindows: k.averageWindows, sriDays: k.sriDays, baselineMinNights: k.baselineMinNights, socialJetLagWindowDays: k.socialJetLagWindowDays };
  Object.assign(k, { averageWindows: [5, 21], sriDays: 9, baselineMinNights: 11, socialJetLagWindowDays: 35 });
  t.after(() => Object.assign(k, was));
  const s = text(await render(t, <OverTime sleep={{ ...sleep, sleepRegularityIndex: null }} />));
  assert.match(s, /5-day average/);
  assert.match(s, /21-day average/);
  assert.doesNotMatch(s, /7-day|28-day/);
});

test('the night’s tags: only the ones it has, each taken off by a tap, the app’s own said to be, and one button for more', async (t) => {
  const { sleep } = await aNight();
  const main = nightsOf(sleep)[0]!;
  assert.ok(main.tags.includes('late_meal'));
  let now: string[] = [];
  const r = await render(t, <NightTags tags={main.tags} byApp={new Set(["late_meal", "alcohol", "late_caffeine", "late_training"])} onChange={(x) => (now = x)} />);
  const labels = r.root.findAll((n) => typeof n.type !== 'string' && typeof n.props.label === 'string' && n.props.onPress).map((n) => n.props.label);
  assert.deepEqual([...new Set(labels)], ['Late meal · from your log', 'Add tag']);
  await act(async () => r.root.findByProps({ accessibilityLabel: 'Remove Late meal', end: 'close' }).props.onPress());
  assert.deepEqual(now, main.tags.filter((x) => x !== 'late_meal'));
});

test('the last nights: a bar each, a tapped one says its hours, the average only once there is more than one', async (t) => {
  const nights = ['14', '15', '16', '17', '18', '19', '20'].map((d, i) => ({ day: `2026-12-${d}`, totalSleepS: i === 6 ? 7.5 * 3600 : null }));
  const r = await render(t, <Nights nights={nights} needS={8 * 3600} onTrends={noop} />);
  assert.doesNotMatch(text(r), /a night"/);
  const chart = r.root.findAll((n) => n.props.accessibilityLabel === 'Sleep by night' && !!n.props.onPress)[0]!;
  await act(async () => chart.props.onPress({ nativeEvent: { locationX: 100_000 } }));
  assert.match(text(r), /7 h 30 min/);
  assert.match(text(r), /Target 8 h/);
});

test('the steps line: the count against the target, Link steps when none and a health store can be linked, else None imported', async (t) => {
  const withTarget = await render(t, <StepsLine steps={8123} target={10000} onOpen={() => undefined} />);
  assert.match(text(withTarget), /8,123 \/ 10,000/);
  let linked = 0;
  const none = await render(t, <StepsLine steps={null} target={null} onLink={() => linked++} onOpen={() => undefined} />);
  await act(async () => none.root.findByProps({ label: 'Link steps' }).props.onPress());
  assert.equal(linked, 1);
  assert.match(text(await render(t, <StepsLine steps={null} target={null} onOpen={() => undefined} />)), /None imported/);
});
