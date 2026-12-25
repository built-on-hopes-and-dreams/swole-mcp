/// <reference types="node" />
// The Progress tab's Body, Diet, Sleep and Together sections rendered in Node from real reads on the
// phone's engine (list_body, get_nutrition_summary with weekly, list_sleep) through the shared
// progress functions, as the tab draws them: measurements as small charts and the photo days; weekly
// intake against target with hide numbers dropping energy and protein per kg; nutrient coverage with
// its unknown share; sleep weeks against the need; Together asking for lifts, then a lift's e1RM with
// relative strength and the comparison held back until each side has enough sessions.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { SLEEP, resolveUnits, trendOn, weeklyDiet, weeklySleep, weeksEnding, type CommandOutput, type SummaryDay } from '@swole/shared';
import { scope } from '../../../test/stubs/user-scope';
import { lifestyleEngine } from '../../../test/lifestyle-kit';
import { createLiveMarks } from '../../data/marks';
import type { DietUnits } from '../diet/format';
import { nightsOf } from '../sleep/types';
import { BodyProgress, DietProgress, SleepProgress, TogetherProgress, TrainingProgress, type DietSummary } from './sections';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = new Date('2026-12-20T06:00:00.000Z');
const DAY = '2026-12-20';
const FROM = '2026-11-23';
const units = resolveUnits({ system: 'metric', custom: {} });
const diet: DietUnits = { energy: 'kcal', food: 'g', fluid: 'ml', bodyMass: 'kg' };
const text = (r: ReactTestRenderer) => JSON.stringify(r.toJSON());
const noop = () => {};
const dayBefore = (n: number) => new Date(Date.parse(`${DAY}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

const render = async (t: TestContext, el: React.ReactElement) => {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(el);
  });
  t.after(() => act(async () => r.unmount()));
  return r;
};

async function aMonth() {
  let now = NOW;
  const { engine } = lifestyleEngine({ now: () => now, sex: 'male', statureM: 1.78 });
  for (let i = 20; i >= 0; i--) await engine.run('log_weight', { massKg: 80 - (20 - i) * 0.05, at: `${dayBefore(i)}T07:00:00.000+05:30`, method: 'manual', note: '' });
  await engine.run('log_measurements', { readings: [{ kind: 'waist_navel', value: 0.87 }], at: `${dayBefore(14)}T07:10:00.000+05:30`, note: '' });
  await engine.run('log_measurements', { readings: [{ kind: 'waist_navel', value: 0.86 }], at: `${DAY}T07:10:00.000+05:30`, note: '' });
  for (const d of [1, 2, 3]) {
    await engine.run('log_food', { at: `${dayBefore(d)}T13:00:00.000+05:30`, items: [{ quick: { label: 'Lunch', values: { energy_j: 9_000_000, protein_g: 150 } } }] });
    now = new Date(`${dayBefore(d)}T15:00:00.000Z`); // a day's completeness is set while it lasts
    await engine.run('set_day_status', { day: dayBefore(d), utcOffsetMin: 330, complete: true });
    now = NOW;
  }
  for (const d of [1, 2]) await engine.run('log_sleep', { startAt: `${dayBefore(d + 1)}T23:30:00.000+05:30`, endAt: `${dayBefore(d)}T06:30:00.000+05:30` });
  await engine.run('update_lifestyle_settings', { sleepNeedS: 8 * 3600, trackedMeasurements: [{ kind: 'waist_navel', side: 'none', pose: 'none' }] });
  const q = async <N extends 'list_body' | 'get_nutrition_summary' | 'list_sleep'>(name: N, input: object) => (await engine.query(name, input)).output as CommandOutput<N>;
  const body = await q('list_body', { fromDay: FROM, toDay: DAY });
  const summary = await q('get_nutrition_summary', { fromDay: FROM, toDay: DAY, weekly: true });
  const sleep = await q('list_sleep', { fromDay: FROM, toDay: DAY });
  scope.engine = engine;
  scope.marks = createLiveMarks({ versionOf: () => null });
  const weeks = weeksEnding(DAY, 4);
  return { engine, body, summary, sleep, weeks, dietWeeks: weeklyDiet(summary.days as SummaryDay[], weeks, trendOn(body.trend)), sleepWeeks: weeklySleep(nightsOf(sleep), sleep.days, weeks) };
}

test('Body: the trend panel, each tracked site as a small chart with its latest, the photo days', async (t) => {
  const { body } = await aMonth();
  const props = { body, units, width: 360, from: FROM, to: DAY, cycleDays: [], phase: null, rateWindow: 14 as const, onRateWindow: noop, tracked: [{ kind: 'waist_navel', side: 'none', pose: 'none' }], onPhotos: noop };
  let s = text(await render(t, <BodyProgress {...props} hide={false} photoDays={[dayBefore(2), dayBefore(9)]} />));
  assert.match(s, /Rate over 14 days/);
  assert.match(s, /86(\.0)? cm/, 'the latest waist reading');
  assert.match(s, /2 readings in this range/);
  assert.match(s, /2 photo days/);
  s = text(await render(t, <BodyProgress {...props} hide={false} tracked={[]} photoDays={[]} />));
  assert.match(s, /Pick the sites you track/);
  assert.match(s, /No photos in this range/);
});

test('Diet: weekly intake against target and the estimate, protein per kg, steps; hide numbers drops energy and protein per kg', async (t) => {
  const { summary, dietWeeks } = await aMonth();
  assert.equal(summary.weeks!.length, 4, 'an estimate slot at each week’s end');
  const last = dietWeeks[3]!;
  assert.equal(last.completeDays, 3);
  let s = text(await render(t, <DietProgress weeks={dietWeeks} summary={summary as DietSummary} units={diet} hide={false} width={360} stepTarget={8000} />));
  assert.match(s, /Intake over 4 weeks, 1 with complete days; last week 2,151 kcal a day/);
  assert.match(s, /Protein per kg/);
  assert.match(s, /1\.9 g/, '150 g over the trend weight');
  assert.match(s, /target 8,000/);
  assert.match(s, /unknown/, 'quick entries have no value for most nutrients');
  s = text(await render(t, <DietProgress weeks={dietWeeks} summary={summary as DietSummary} units={diet} hide width={360} stepTarget={null} />));
  assert.match(s, /Energy is hidden/);
  assert.doesNotMatch(s, /kcal/);
  assert.doesNotMatch(s, /1\.9 g/);
});

test('Diet: no coverage until a day is complete', async (t) => {
  const { dietWeeks, summary } = await aMonth();
  const s = text(await render(t, <DietProgress weeks={dietWeeks} summary={{ ...(summary as DietSummary), nutrients: [] }} units={diet} hide={false} width={360} stepTarget={null} />));
  assert.match(s, /Coverage shows once a day in the range is marked complete/);
});

test('Sleep: a day’s sleep each week against the need, efficiency and regularity; HRV explained when no device writes it', async (t) => {
  const { sleepWeeks } = await aMonth();
  assert.equal(sleepWeeks[3]!.sleepDays, 2);
  let s = text(await render(t, <SleepProgress weeks={sleepWeeks} needS={8 * 3600} width={360} />));
  assert.match(s, /7 h 00 min/);
  assert.match(s, /the line is your need, 8 h 00 min/);
  assert.match(s, /Midpoint movement over 4 weeks/);
  assert.match(s, /HRV comes from a watch or ring/);
  s = text(await render(t, <SleepProgress weeks={sleepWeeks} needS={null} width={360} />));
  assert.match(s, /Set your sleep need/);
});

test('Together: asks for lifts; a lift’s e1RM with relative strength; the comparison only with enough sessions each side', async (t) => {
  const { body } = await aMonth();
  const props = { trend: body.trend, units, width: 360, from: FROM, to: DAY, needS: 8 * 3600, minEach: SLEEP.compareMinEach, onPick: noop };
  let s = text(await render(t, <TogetherProgress {...props} lifts={[]} hide={false} perf={{ points: [], comparison: null }} />));
  assert.match(s, /Pick the lifts to follow/);
  assert.match(s, /Pick lifts/);
  const at = (d: number) => `${dayBefore(d)}T10:00:00.000Z`;
  const lift = { id: 'cat-bench', name: 'Bench', points: [{ workoutId: 'a', at: at(8), value: 100 }, { workoutId: 'b', at: at(1), value: 104 }], relative: [{ workoutId: 'a', at: at(8), value: 1.25 }, { workoutId: 'b', at: at(1), value: 1.3 }] };
  const perf = { points: [{ workoutId: 'b', nightS: 7 * 3600, change: 0.04 }], comparison: null };
  s = text(await render(t, <TogetherProgress {...props} lifts={[lift]} hide={false} perf={perf} />));
  assert.match(s, /Bench: estimated 1-rep max over 2 sessions in this range, latest 104 kg/);
  assert.match(s, /Relative strength: 1\.3 × body weight \(2 sessions with a weigh-in\)/);
  assert.match(s, new RegExp(`A comparison shows once there are ${SLEEP.compareMinEach} sessions after short nights`));
  assert.match(s, /Change lifts/);
  const cmp = { short: { mean: -0.01, n: 6 }, rested: { mean: 0.02, n: 7 } };
  s = text(await render(t, <TogetherProgress {...props} lifts={[lift]} hide perf={{ ...perf, comparison: cmp }} />));
  assert.match(s, /sessions averaged −1% \(6 sessions\); after the rest, \+2% \(7 sessions\)/);
  assert.doesNotMatch(s, /Relative strength/, 'hidden with numbers');
});

test('Training: the range’s workouts, sets, volume and length, weekly bars, medals by week and where the work went; empty weeks say so', async (t) => {
  const weeks = weeksEnding(DAY, 2).map((w, i) => ({ ...w, sessions: i + 1, sets: 10 * (i + 1), volumeKg: 2000 * (i + 1), durationMs: 3_600_000 * (i + 1), records: i }));
  const focus = [
    { groupId: 'quads', label: 'Quads', share: 0.6 },
    { groupId: 'chest', label: 'Chest', share: 0.4 },
  ];
  let r = await render(t, <TrainingProgress weeks={weeks} focus={focus} units={units} width={320} />);
  let s = text(r);
  assert.match(s, /Training/);
  assert.match(s, /"Workouts"/);
  assert.match(s, /"3"/, 'three workouts in the range');
  assert.match(s, /"30"/, 'thirty sets');
  assert.match(s, /6,?000 kg|6000 kg|6 t/, 'volume in the user’s unit');
  assert.match(s, /3 h/);
  assert.match(s, /1 medal in these weeks: 1 in the week to/);
  assert.match(s, /Quads/);
  assert.match(s, /60%/);
  assert.match(s, /Volume over 2 weeks; last week/);
  r.unmount();
  r = await render(t, <TrainingProgress weeks={weeks.map((w) => ({ ...w, sessions: 0, sets: 0, volumeKg: 0, durationMs: 0, records: 0 }))} focus={[]} units={units} width={320} />);
  s = text(r);
  assert.match(s, /No finished workouts in these weeks yet/);
});
