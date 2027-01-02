/// <reference types="node" />
// Progress and the pages of trends in Lifestyle, rendered in Node from real reads on the phone's engine, with every
// figure compared with what was logged: weeks of training as the workouts' own cards count them (bodyweight sets and
// PRs too), food of complete days only, steps of whole days only, sleep against the need, and what stands there with
// little or nothing logged. Hidden numbers stay hidden.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { CONSENT_NOTICES, TREND_COLORS, COUNTED_BY_DEFAULT, resolveUnits, muscleStrength, trendOn, weeklyDiet, weeklySleep, weeklyTraining, weeksEnding, type CommandOutput, type SummaryDay, type TrainingWeek } from '@swole/shared';
import { scope } from '../../../test/stubs/user-scope';
import { lifestyleEngine } from '../../../test/lifestyle-kit';
import { createLiveMarks } from '../../data/marks';
import type { DietUnits } from '../diet/format';
import { FoodTrends, StepsTrend, type DietSummary } from '../diet/FoodTrends';
import { SleepAndLifts, SleepWeeks } from '../sleep/SleepTrends';
import { TimeChart } from '../../ui/TimeChart';
import { nightsOf } from '../sleep/types';
import { statContextOf } from '../workout/format';
import { trendColor } from '../muscles/looks';
import { atlas } from '../../theme/atlas';
import { matcha } from '../../theme/matcha';
import { ronin } from '../../theme/ronin';
import { LiftOverTime } from './LiftOverTime';
import type { LiftView } from './lifts';
import { liftView } from './lifts';
import { MuscleTrends } from './MuscleTrends';
import { Strength, TrainingWeeks } from './Training';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = new Date('2026-12-20T06:00:00.000Z');
const DAY = '2026-12-20';
const FROM = '2026-11-23';
const units = resolveUnits({ system: 'metric', custom: {} });
const diet: DietUnits = { energy: 'kcal', food: 'g', fluid: 'ml', bodyMass: 'kg' };
const noop = () => {};
const dayBefore = (n: number) => new Date(Date.parse(`${DAY}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/** What a page says, in order. */
const words = (r: ReactTestRenderer) => {
  const out: string[] = [];
  const walk = (n: unknown): void => {
    if (typeof n === 'string') out.push(n);
    else if (Array.isArray(n)) n.forEach(walk);
    else if (n && typeof n === 'object') walk((n as { children: unknown }).children);
  };
  walk(r.toJSON());
  return out.join(' | ');
};
const render = async (t: TestContext, el: React.ReactElement) => {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(el);
  });
  t.after(() => act(async () => r.unmount()));
  return r;
};
const says = (r: ReactTestRenderer, label: RegExp) => r.root.findAll((n: ReactTestInstance) => typeof n.props.accessibilityLabel === 'string' && label.test(n.props.accessibilityLabel) && !!n.props.onPress)[0]!;
const press = (n: ReactTestInstance, e?: unknown) => act(async () => n.props.onPress(e));

async function aMonth() {
  let now = NOW;
  const { engine } = lifestyleEngine({ now: () => now, sex: 'male', statureM: 1.78 });
  for (let i = 20; i >= 0; i--) await engine.run('log_weight', { massKg: 80, at: `${dayBefore(i)}T07:00:00.000+05:30`, method: 'manual', note: '' });
  for (const [d, kcal, protein] of [[1, 2000, 120], [2, 2400, 160], [9, 3000, 140], [3, 500, 10]] as const) {
    await engine.run('log_food', { at: `${dayBefore(d)}T13:00:00.000+05:30`, items: [{ quick: { label: 'Lunch', values: { energy_j: kcal * 4184, protein_g: protein, calcium_mg: 500 } } }] });
    if (d === 3) continue; // Logged in part: never marked complete.
    now = new Date(`${dayBefore(d)}T15:00:00.000Z`); // a day's completeness is set while it lasts
    await engine.run('set_day_status', { day: dayBefore(d), utcOffsetMin: 330, complete: true });
    now = NOW;
  }
  await engine.run('give_consent', { purpose: 'health_connect', noticeVersion: CONSENT_NOTICES.health_connect.version });
  const origin = 'com.example.steps';
  await engine.run('import_health_records', { platform: 'health_connect', origins: [{ packageName: origin, label: 'Steps' }], records: [[0, 500], [1, 9000], [2, 11000], [8, 6000]].map(([d, steps]) => ({ kind: 'steps', origin, day: dayBefore(d!), steps })) });
  for (const [d, start] of [[1, '23:30'], [2, '22:30'], [8, '23:30']] as const) await engine.run('log_sleep', { startAt: `${dayBefore(d + 1)}T${start}:00.000+05:30`, endAt: `${dayBefore(d)}T06:30:00.000+05:30` });
  await engine.run('update_lifestyle_settings', { sleepNeedS: 8 * 3600 });
  const q = async <N extends 'list_body' | 'get_nutrition_summary' | 'list_sleep'>(name: N, input: object) => (await engine.query(name, input)).output as CommandOutput<N>;
  const body = await q('list_body', { fromDay: FROM, toDay: DAY });
  const summary = await q('get_nutrition_summary', { fromDay: FROM, toDay: DAY, weekly: true });
  const sleep = await q('list_sleep', { fromDay: FROM, toDay: DAY });
  scope.engine = engine;
  scope.marks = createLiveMarks({ versionOf: () => null });
  const weeks = weeksEnding(DAY, 4);
  const whole = [{ from: FROM, to: DAY }];
  const food = (ws: typeof weeks) => weeklyDiet(summary.days as SummaryDay[], ws, trendOn(body.trend), DAY);
  const nights = nightsOf(sleep);
  return { summary: summary as DietSummary, food: { weeks: food(weeks), whole: food(whole)[0]! }, sleep: { weeks: weeklySleep(nights, sleep.days, weeks), whole: weeklySleep(nights, sleep.days, whole)[0]! } };
}

/** A tap on the chart's last bar. */
const lastWeek = (r: ReactTestRenderer) => press(r.root.findAll((n) => / by week$/.test(String(n.props.accessibilityLabel ?? '')) && !!n.props.onPress)[0]!, { nativeEvent: { locationX: 100_000 } });

const week = (i: number, over: Partial<TrainingWeek>): TrainingWeek => ({ ...weeksEnding(DAY, 4)[i]!, sessions: 0, sets: 0, volumeKg: 0, durationMs: 0, prs: 0, ...over });

test('Training: totals over the range, one chart; tapping a figure draws it, tapping a bar says its week', async (t) => {
  const weeks = [week(0, { sessions: 1, sets: 10, volumeKg: 1000, durationMs: 3_600_000, prs: 2 }), week(1, {}), week(2, { sessions: 2, sets: 20, volumeKg: 2000, durationMs: 7_200_000 }), week(3, { sessions: 3, sets: 30, volumeKg: 3000, durationMs: 5_400_000, prs: 1 })];
  const r = await render(t, <TrainingWeeks weeks={weeks} units={units} />);
  assert.match(words(r), /Volume \| 6,000 kg/);
  assert.match(words(r), /Workouts \| 6 /);
  assert.match(words(r), /Sets \| 60 /);
  assert.match(words(r), /4 weeks|– 20 Dec \| 3 PRs /, 'the range’s own days, and its PRs once');
  assert.doesNotMatch(words(r), /3,000 kg/, 'no week until one is tapped');
  await lastWeek(r);
  assert.match(words(r), /Last 7 days \| 3,000 kg · 1 PR /);
  await press(says(r, /^Workouts, 6$/));
  assert.match(words(r), /Last 7 days \| 3 · 1 PR /);
  const chart = r.root.findAll((n) => n.props.accessibilityLabel === 'Workouts by week' && !!n.props.onPress)[0]!;
  await press(chart, { nativeEvent: { locationX: 1 } });
  assert.match(words(r), /\| [^|]*23[^|]* – [^|]*29[^|]* \| 1 · 2 PRs /, 'the first week, by its own days');
  await act(async () => chart.props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
  assert.match(words(r), /\| No workouts /, 'a week with no workout');
  assert.doesNotMatch(words(r), /3 PRs/, 'a week is picked');
  const before = words(r);
  await press(chart, { nativeEvent: {} });
  assert.equal(words(r), before, 'a screen reader’s press has no place, and changes nothing');
  assert.equal(r.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === 'Sets, 60').length, 1, 'said once');
});

test('Training counts a workout as its card does: a bodyweight set at the latest weight, a set with three bests as one PR', () => {
  const facts = { pullups: { muscles: [{ slug: 'lats', share: 1 }], bodyFraction: 1 } } as const;
  const workout = {
    id: 'w', startedAt: '2026-12-18T10:00:00.000Z', endedAt: '2026-12-18T11:00:00.000Z', bodyMassKg: null,
    records: ['heaviest', 'e1rm', 'set_volume'].map((metric) => ({ exerciseInstanceId: 'e', setId: 's', exerciseId: 'pullups', metric, value: 1, rank: 1 })),
    exercises: [{ id: 'e', exerciseId: 'pullups', name: 'Pull-ups', metrics: ['reps'], setTypes: ['main'], display: {}, note: '', sets: [{ id: 's', type: 'main', values: { reps: 5 }, doneAt: '2026-12-18T10:10:00.000Z' }] }],
  } as never;
  const ctx = statContextOf({ facts: (id: string) => (facts as never as Record<string, never>)[id], counted: COUNTED_BY_DEFAULT }, 80);
  const [w] = weeklyTraining([{ day: '2026-12-18', workout }], weeksEnding(DAY, 1), ctx);
  assert.deepEqual([w!.volumeKg, w!.prs], [400, 1]);
});

const at = (d: number) => `${dayBefore(d)}T10:00:00.000Z`;
const bench: LiftView = { id: 'cat-bench', name: 'Bench', glyph: 'barbell', display: {}, best: [], points: [{ workoutId: 'z', at: at(40), value: 80 }, { workoutId: 'a', at: at(8), value: 100 }, { workoutId: 'b', at: at(1), value: 104 }], relative: [{ workoutId: 'a', at: at(8), value: 1.25 }, { workoutId: 'b', at: at(1), value: 1.3 }] };

test('Strength: one row a lift, now and how far it moved in the range; body weight only when numbers show', async (t) => {
  let opened = '';
  const props = { weeks: weeksEnding(DAY, 4), units, onOpen: (id: string) => (opened = id), onChoose: noop };
  let r = await render(t, <Strength {...props} lifts={[bench, { ...bench, id: 'old', name: 'Old', points: bench.points.slice(0, 1), relative: [] }]} hide={false} />);
  assert.match(words(r), /Bench \| 1\.30 × body weight \| 104 kg \| \+4 kg/);
  assert.match(words(r), /Old \| Not trained in these weeks/);
  await press(says(r, /^Bench/));
  assert.equal(opened, 'cat-bench');
  r = await render(t, <Strength {...props} lifts={[bench]} hide />);
  assert.doesNotMatch(words(r), /body weight/);
  assert.match(words(await render(t, <Strength {...props} lifts={[]} hide={false} />)), /Lifts with weight and reps show here/);
});

test('A lift: its 1-rep max over the range, then against body weight unless numbers are hidden', async (t) => {
  const props = { lift: bench, trend: [{ day: dayBefore(8), massKg: 80, trendKg: 80 }, { day: dayBefore(1), massKg: 79, trendKg: 79.9 }], weeks: weeksEnding(DAY, 4), units };
  assert.match(words(await render(t, <LiftOverTime {...props} hide={false} />)), /104 \|  kg \| \+4 kg in these weeks.*Against your body weight.*1\.30 × body weight.*Weight trend/s);
  assert.doesNotMatch(words(await render(t, <LiftOverTime {...props} hide />)), /body weight|Weight trend/);
});

test('A lift’s line runs through its workouts, or through each week’s best past twelve, when a light day is a dot off it', async (t) => {
  const light = { ...bench, points: [...bench.points, { workoutId: 'c', at: at(3), value: 70 }] };
  const drawn = async (lift: LiftView) => {
    const r = await render(t, <LiftOverTime lift={lift} trend={[]} weeks={weeksEnding(DAY, 4)} units={units} hide />);
    const line = r.root.findAll((n) => typeof n.type === 'string' && typeof n.props.d === 'string');
    assert.equal(line.length, 1);
    return { pieces: line[0]!.props.d.split('C').length - 1, dots: r.root.findAll((n) => typeof n.type === 'string' && n.props.cx !== undefined).length };
  };
  assert.deepEqual(await drawn({ ...light, points: [...light.points].sort((a, b) => a.at.localeCompare(b.at)) }), { pieces: 2, dots: 3 });
  // Fourteen days in a row, in three weeks at most: every day a dot, the line by the week.
  const many = await drawn({ ...bench, points: Array.from({ length: 14 }, (_, i) => ({ workoutId: `m${i}`, at: at(14 - i), value: 100 + (i % 3) })) });
  assert.equal(many.dots, 14);
  assert.ok(many.pieces <= 2, `${many.pieces}`);
});

test('Strength draws one workout as a dot on a faint line, and two as a line', async (t) => {
  const row = async (n: number) => {
    const r = await render(t, <Strength weeks={weeksEnding(DAY, 4)} units={units} onOpen={noop} onChoose={noop} hide lifts={[{ ...bench, points: bench.points.slice(-n), relative: [] }]} />);
    const all = (kind: string) => r.root.findAll((x) => (x.type as unknown) === kind).length;
    return { curve: r.root.findAll((x) => typeof x.type === 'string' && typeof x.props.d === 'string').length > 0, line: all('Line'), moved: /\+4 kg/.test(words(r)) };
  };
  assert.deepEqual([await row(1), await row(2)], [{ curve: false, line: 1, moved: false }, { curve: true, line: 0, moved: true }]);
});

test('a line is one curve through its readings, dashed where nothing was measured for more than two weeks', async (t) => {
  const chart = async (...xs: number[]) => {
    const r = await render(t, <TimeChart width={320} from={1} to={100} dots={[]} line={xs.map((x, i) => ({ x, y: 80 + i }))} format={String} summary="Weight" />);
    return r.root.findAll((n) => (n.type as unknown) === 'Path').map((n) => [String(n.props.d).split('C').length - 1, n.props.strokeDasharray !== undefined]);
  };
  assert.deepEqual(await chart(1, 40, 42, 56, 90), [[1, true], [2, false], [1, true]]);
  assert.deepEqual(await chart(40), [], 'one reading has no line');
  assert.deepEqual(await chart(40, 41), [[1, false]]);
});

const LIFTS: Record<string, { name: string; slug: string }> = { press: { name: 'Press', slug: 'mid-chest' }, curl: { name: 'Curl', slug: 'biceps' }, row: { name: 'Row', slug: 'lats' } };
const muscleCtx = statContextOf({ facts: (id: string) => (LIFTS[id] ? { muscles: [{ slug: LIFTS[id].slug, share: 1 }], bodyFraction: 0 } : undefined) as never, counted: COUNTED_BY_DEFAULT }, 80);
const library = { get: (id: string) => ({ id, name: LIFTS[id]!.name, metrics: ['load', 'reps'], muscles: [{ slug: LIFTS[id]!.slug, share: 1 }], bodyFraction: 0, equipment: [] }), counted: () => COUNTED_BY_DEFAULT } as never;
/** A workout `d` days ago with one set of 1 rep a lift, so its estimate is its weight. */
const did = (d: number, lifts: Record<string, number>) => ({
  day: dayBefore(d),
  workout: {
    id: `w${d}`, startedAt: at(d), endedAt: at(d), bodyMassKg: 80, records: [],
    exercises: Object.entries(lifts).map(([id, load]) => ({ id: `${id}${d}`, exerciseId: id, name: id, metrics: ['load', 'reps'], setTypes: ['main'], display: {}, note: '', sets: [{ id: `${id}${d}s`, type: 'main', values: { load, reps: 1 }, doneAt: at(d) }] })),
  } as never,
});
const trends = (sessions: ReturnType<typeof did>[], onOpen: (id: string) => void = noop) => {
  const liftOf = (id: string) => liftView(id, sessions.map((s) => s.workout as never).filter((w: { exercises: { exerciseId: string }[] }) => w.exercises.some((e) => e.exerciseId === id)), library, 80);
  return { liftOf, el: <MuscleTrends strength={muscleStrength(sessions, muscleCtx, { from: FROM, to: DAY })} days={28} units={units} liftOf={liftOf} onOpen={onOpen} /> };
};

test('Strength by muscle: up first, each told by a mark and in words, and a muscle shows the lifts behind it as Strength has them', async (t) => {
  const sessions = [27, 24, 20, 17, 13, 10, 6, 3, 0].map((d, i) => did(d, { press: 40 + i, curl: 24 - i, ...(i > 7 ? { row: 60 } : {}) }));
  let opened = '';
  const { el, liftOf } = trends(sessions, (id) => (opened = id));
  const r = await render(t, el);
  assert.match(words(r), /Strength by muscle.*Last 4 weeks.*Weaker \| Stronger \| No trend yet \| Chest \| Biceps \| No trend yet: lats$/);
  assert.ok(says(r, /^Chest, Stronger, \+2\d%$/) && says(r, /^Biceps, Weaker, −2\d%$/));
  await press(says(r, /^Chest/));
  assert.match(words(r), /Stronger, \+2\d%.*Press \| 23 Nov to 20 Dec, 9 workouts \| \+7\.9 kg \| 40\.1 kg to 48 kg/);
  await press(says(r, /^Press/));
  assert.equal(opened, 'press');
  // The Strength card says the same of the lift.
  const card = await render(t, <Strength lifts={[liftOf('press'), liftOf('curl')]} weeks={weeksEnding(DAY, 4)} units={units} hide onOpen={noop} onChoose={noop} />);
  assert.match(words(card), /Press \| 48 kg \| \+7\.9 kg \| Curl \| 16 kg \| −/);
});

test('a mark has the colours of the body: red, amber and green in every theme', () => {
  for (const t of [atlas, matcha, ronin]) assert.deepEqual([0, 0.5, 1].map((up) => trendColor(t, up)), Object.values(TREND_COLORS[t.scheme]).map((x) => x.toLowerCase()), t.id);
});

test('Strength by muscle on day one: nothing coloured, and the day the first colours can come', async (t) => {
  const r = await render(t, trends([did(0, { press: 40 })]).el);
  assert.match(words(r), /First colours from 4 Jan/);
  assert.doesNotMatch(words(r), /%|No trend yet:/);
});

test('Food: the average of the complete days, never of a day logged in part; hidden energy stays hidden', async (t) => {
  const { food, summary } = await aMonth();
  const r = await render(t, <FoodTrends {...food} summary={summary} units={diet} hide={false} />);
  assert.match(words(r), /Eaten a day \| 2,467 kcal/, '2,000, 2,400 and 3,000');
  assert.match(words(r), /Protein a day \| 140 g/);
  assert.match(words(r), /Protein per kg \| 1\.8 g/, '140 g at 80 kg');
  await lastWeek(r);
  assert.match(words(r), /Last 7 days \| 2,200 /, '2,000 and 2,400');
  assert.match(words(r), /A day, over 3 complete days/);
  // Quick entries list no vitamins: not known, never drawn as none eaten.
  assert.match(words(r), /Vitamins \| D, B12 not known/);
  const hidden = words(await render(t, <FoodTrends {...food} summary={summary} units={diet} hide />));
  assert.match(hidden, /Protein a day/);
  assert.doesNotMatch(hidden, /kcal|per kg/);
});

test('Steps: the whole days with a count, not today so far', async (t) => {
  const { food } = await aMonth();
  const r = await render(t, <StepsTrend {...food} target={8000} />);
  await lastWeek(r);
  const s = words(r);
  assert.match(s, /Steps a day \| 8,667/, '9,000, 11,000 and 6,000');
  assert.match(s, /Last 7 days \| 10,000/);
  assert.match(s, /Target 8,000/);
});

test('Sleep: a day’s sleep by week against the need; HRV only once something records it', async (t) => {
  const { sleep } = await aMonth();
  const r = await render(t, <SleepWeeks {...sleep} needS={8 * 3600} />);
  await lastWeek(r);
  const s = words(r);
  assert.match(s, /Sleep a day \| 7 h 20 min/, '7, 8 and 7 hours');
  assert.match(s, /Last 7 days \| 7 h 30 min/);
  assert.match(s, /Target 8 h/);
  assert.doesNotMatch(s, /HRV/);
  // A night with no time in bed has no efficiency: the figure is left out, not drawn empty.
  const none = { ...sleep.whole, efficiency: null };
  assert.doesNotMatch(words(await render(t, <SleepWeeks weeks={sleep.weeks.map((w) => ({ ...w, efficiency: null }))} whole={none} needS={null} />)), /Efficiency/);
});

test('Sleep and strength: counts always, the comparison only with enough sessions on each side', async (t) => {
  const points = [{ workoutId: 'b', nightS: 7 * 3600, change: 0.04 }];
  assert.match(words(await render(t, <SleepAndLifts perf={{ points, comparison: null }} needS={8 * 3600} />)), /1 session with sleep the night before.*after a few more sessions/s);
  assert.match(words(await render(t, <SleepAndLifts perf={{ points, comparison: null }} needS={null} />)), /Set your sleep target/);
  assert.match(words(await render(t, <SleepAndLifts perf={{ points, comparison: { short: { mean: -0.01, n: 6 }, rested: { mean: 0.02, n: 7 } } }} needS={8 * 3600} />)), /After short nights −1% on average \(6 sessions\), after the rest \+2% \(7\)/);
  assert.equal(words(await render(t, <SleepAndLifts perf={{ points: [], comparison: null }} needS={null} />)), '');
});

test('nothing logged: one line, no empty charts', async (t) => {
  const none = weeksEnding(DAY, 4);
  const food = weeklyDiet([], none, () => null, DAY);
  assert.equal(words(await render(t, <FoodTrends weeks={food} whole={food[0]!} summary={{ nutrients: [], weeks: null }} units={diet} hide={false} />)), 'Days you mark complete in Food show here.');
  assert.equal(words(await render(t, <StepsTrend weeks={food} whole={food[0]!} target={8000} />)), 'Your first whole day of steps shows here');
  assert.equal(words(await render(t, <TrainingWeeks weeks={[0, 1, 2, 3].map((i) => week(i, {}))} units={units} />)), 'No workouts in these weeks');
  const sleep = weeklySleep([], [], none);
  assert.equal(words(await render(t, <SleepWeeks weeks={sleep} whole={sleep[0]!} needS={null} />)), 'No sleep in these weeks');
});
