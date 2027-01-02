// Whether a muscle's lifts go up or down (ADR 0122): what a line needs, what bends it and what doesn't, how sure the words are, and
// which muscles a lift speaks for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../calendar.ts';
import { COUNTED_BY_DEFAULT } from '../set-types.ts';
import { rng } from '../stats.ts';
import type { ExerciseFacts, StatContext, Workout } from '../workout.ts';
import { STRENGTH, isLine, liftLine, mainMuscles, muscleStrength, noiseOf, readingOf, strengthPoints, verdictOf, type LiftLine, type StrengthPoint } from './strength.ts';

const T = '2027-03-28';
const LAST = (to: string, days = 28) => ({ from: addDays(to, -(days - 1)), to });
const pt = (ago: number, kg: number, reps = 5): StrengthPoint => ({ workoutId: `${ago}`, at: '', day: addDays(T, -ago), kg, reps });
const line = (points: StrengthPoint[], today = T): LiftLine => {
  const l = liftLine(points, today);
  assert.ok(isLine(l), JSON.stringify(l));
  return l;
};

const facts: Record<string, ExerciseFacts> = {
  bench: { muscles: [{ slug: 'mid-chest', share: 0.6 }, { slug: 'triceps', share: 0.3 }, { slug: 'front-delt', share: 0.1 }], bodyFraction: 0 },
  curl: { muscles: [{ slug: 'biceps', share: 1 }], bodyFraction: 0 },
  plank: { muscles: [{ slug: 'abs', share: 1 }], bodyFraction: 0 },
  pullup: { muscles: [{ slug: 'lats', share: 1 }], bodyFraction: 1 },
};
const ctx = (w: Workout): StatContext => ({ facts: (id) => facts[id], bodyMassKg: w.bodyMassKg, counted: COUNTED_BY_DEFAULT });
type SetOf = [Record<string, number>, string?, boolean?];
const session = (ago: number, lifts: Record<string, SetOf[]>, bodyMassKg: number | null = 80) => {
  const day = addDays(T, -ago);
  const at = `${day}T10:00:00.000Z`;
  const exercises = Object.entries(lifts).map(([exerciseId, sets]) => ({ exerciseId, sets: sets.map(([values, type = 'main', done = true]) => ({ values, type, doneAt: done ? at : null })) }));
  return { day, workout: { id: `w${ago}`, startedAt: at, bodyMassKg, exercises } as unknown as Workout };
};
const climb = (from: number, by: number, lift = 'bench') => [28, 21, 14, 7, 0].map((ago, i) => session(ago, { [lift]: [[{ load: from + by * i, reps: 5 }]] }));

test('a line needs three workouts over 15 days, and one in the last 28', () => {
  assert.equal(liftLine([], T), null);
  const why = (ps: StrengthPoint[]) => (liftLine(ps, T) as { why?: string }).why;
  assert.equal(why([pt(20, 100), pt(0, 105)]), 'few');
  assert.equal(why([pt(14, 100), pt(7, 102), pt(0, 105)]), 'few', '14 days');
  assert.equal(why([pt(15, 100), pt(7, 102), pt(0, 105)]), undefined);
  assert.equal(why([pt(60, 100), pt(40, 102), pt(28, 105)]), 'stale');
  assert.equal(why([pt(60, 100), pt(40, 102), pt(27, 105)]), undefined);
});

test('the line goes where the workouts go, whatever one of them says', () => {
  const steady = line([pt(28, 100), pt(21, 101), pt(14, 102), pt(7, 103), pt(0, 104)]);
  assert.ok(Math.abs(steady.endKg - steady.startKg - 4) < 0.1, `${steady.startKg} to ${steady.endKg}`);
  assert.deepEqual([steady.from, steady.to, steady.workouts], [addDays(T, -28), T, 5]);
  const typo = line([pt(28, 100), pt(21, 101), pt(14, 1020), pt(7, 103), pt(0, 104)]);
  assert.ok(Math.abs(typo.change - steady.change) < 0.01, 'a weight typed wrong');
});

test('a drop counts once it was there before the last 7 days', () => {
  const light = [pt(28, 100), pt(21, 100), pt(14, 101), pt(3, 80), pt(0, 80)];
  const l = liftLine(light, T);
  assert.ok(!isLine(l) ? l!.why === 'light' : l.change >= 0);
  assert.ok(line([pt(27, 100), pt(20, 96), pt(13, 92), pt(6, 88), pt(0, 84)]).change < -0.07, 'trained once a week, in the 4 weeks shown');
  assert.equal((liftLine([pt(20, 100), pt(13, 100), pt(0, 80)], T) as { why?: string }).why, 'light');
  assert.ok(line([pt(28, 100), pt(21, 96), pt(14, 92), pt(7, 88), pt(0, 84)]).change < -0.1, 'one that went on for weeks');
});

test('many workouts are read by each week’s best', () => {
  const pts = Array.from({ length: 24 }, (_, i) => pt(83 - i * 3.5 - (i % 2 ? 0.5 : 0), i % 2 ? 80 : 100 + i));
  const l = line(pts.map((p, i) => ({ ...p, day: addDays(T, -Math.round(83 - i * 3.5)) })));
  assert.ok(l.course.length <= 12 && l.workouts === 24);
  assert.ok(l.course.every((kg) => kg >= 100), 'never a light day');
});

test('colour: even is the middle, and the same rise is surer over more workouts and with steadier ones', () => {
  const noise = noiseOf([]);
  assert.equal(noise.df, STRENGTH.noiseWorth);
  const up = (l: LiftLine, n = noise) => readingOf([{ exerciseId: 'x', side: null, share: 1, line: l }], n)!.up;
  assert.equal(up(line([pt(28, 100), pt(14, 100), pt(0, 100)])), 0.5);
  const rise = (n: number, by: number) => line(Array.from({ length: n }, (_, i) => pt(28 - (28 * i) / (n - 1), 100 * (1 + (by * i) / (n - 1)))).map((p) => ({ ...p })));
  assert.ok(up(rise(5, 0.1)) > up(rise(3, 0.1)));
  assert.ok(Math.abs(up(rise(5, 0.1)) + up(line([pt(28, 110), pt(21, 107.4), pt(14, 104.9), pt(7, 102.4), pt(0, 100)])) - 1) < 0.02, 'down as red as up is green');
  const own = noiseOf(Array.from({ length: 10 }, () => rise(5, 0.1)));
  assert.ok(own.variance < noise.variance && up(rise(5, 0.1), own) > up(rise(5, 0.1)), 'their own steady workouts');
  assert.ok(line([pt(28, 100, 20), pt(14, 100, 20), pt(0, 100, 20)]).spread > line([pt(28, 100), pt(14, 100), pt(0, 100)]).spread, 'sets of many reps say less');
});

test('words: 75% is likely, 90% is sure, both ways', () => {
  assert.deepEqual([0.9, 0.89, 0.75, 0.74, 0.5, 0.26, 0.25, 0.11, 0.1].map(verdictOf), ['up', 'likely up', 'likely up', 'unclear', 'unclear', 'unclear', 'likely down', 'likely down', 'down']);
});

test('over many made-up people, one whose strength stands still is seldom called stronger or weaker, and one who gains is', () => {
  const r = rng(7);
  const share = (perWeek: number, says: (v: string) => boolean) => {
    let hit = 0;
    for (let k = 0; k < 300; k++) {
      const lines = [0, 1, 2, 3].map(() => line(Array.from({ length: 24 }, (_, i) => pt(Math.round(83 - i * 3.5), 100 * Math.exp((perWeek * i) / 2 + r.normal(0, 0.05))))));
      if (says(verdictOf(readingOf(lines.slice(0, 2).map((l, i) => ({ exerciseId: `${i}`, side: null, share: 0.5, line: l })), noiseOf(lines))!.up))) hit++;
    }
    return hit / 300;
  };
  assert.ok(share(0, (v) => v === 'up' || v === 'down') < 0.2);
  assert.ok(share(0.01, (v) => v === 'up') > 0.9);
  assert.ok(share(-0.01, (v) => v === 'down') > 0.7);
  assert.equal(share(0.01, (v) => v === 'down'), 0);
});

test('a lift speaks for the muscles that do an even part of it or more', () => {
  const m = mainMuscles(facts.bench!.muscles);
  assert.deepEqual([...m.groups.keys()], ['chest']);
  assert.ok(m.leaves.has('mid-chest') && m.leaves.size === 1);
  const incline = mainMuscles([{ slug: 'upper-chest', share: 0.5 }, { slug: 'mid-chest', share: 0.1 }, { slug: 'front-delt', share: 0.4 }]);
  assert.deepEqual([...incline.leaves.keys()].sort(), ['mid-chest', 'upper-chest'], 'every part of a main group that it works, by how much');
  assert.deepEqual([...mainMuscles([{ slug: 'quads', share: 0.5 }, { slug: 'glutes', share: 0.5 }]).groups.keys()].sort(), ['glutes', 'quads']);
});

test('points: done sets that count, 1 to 20 reps, with a weight; body weight is part of a pull-up', () => {
  const s = [session(1, { bench: [[{ load: 100, reps: 5 }], [{ load: 200, reps: 5 }, 'warmup'], [{ load: 300, reps: 5 }, 'main', false], [{ load: 90, reps: 21 }]], pullup: [[{ reps: 1 }]], plank: [[{ duration: 60 }]] })];
  assert.deepEqual(strengthPoints(s, 'bench', ctx).map((p) => Math.round(p.kg)), [117]);
  assert.deepEqual(strengthPoints(s, 'pullup', ctx).map((p) => p.kg), [80]);
  assert.deepEqual(strengthPoints(s, 'plank', ctx), []);
});

test('the body: green where the lifts go up, red where they go down, nothing where nothing says so', () => {
  const s = [...climb(100, 4), ...climb(40, -3, 'curl'), ...climb(0, 0, 'plank')];
  const m = muscleStrength(s, ctx, LAST(T));
  assert.ok(m.groups.get('chest')!.up > 0.9 && m.groups.get('biceps')!.up < 0.1);
  assert.deepEqual(m.groups.get('chest')!.lifts.map((l) => l.exerciseId), ['bench']);
  assert.ok(!m.groups.has('triceps') && !m.groups.has('abs'), 'in passing, or with no weight');
  assert.ok(m.muscles.get('mid-chest')!.left!.up > 0.9);
  assert.equal(m.first, null);
});

test('lifts that go apart are no clear change, however sure each is', () => {
  const go = (by: number) => line(Array.from({ length: 12 }, (_, i) => pt(77 - i * 7, 100 * Math.exp((by * i) / 11))));
  const both = [go(0.25), go(-0.25)].map((l, i) => ({ exerciseId: `${i}`, side: null, share: 0.5, line: l }));
  const r = (ps: typeof both) => verdictOf(readingOf(ps, noiseOf(both.map((p) => p.line)))!.up);
  assert.deepEqual([r(both), r([both[0]!]), r([both[1]!]), r([both[0]!, { ...both[0]!, exerciseId: '2' }])], ['unclear', 'up', 'down', 'up']);
  const uneven = [go(0.22), go(-0.35)].map((l, i) => ({ exerciseId: `${i}`, side: null, share: 1, line: l }));
  assert.equal(r(uneven), 'unclear');
});

test('a muscle trained only in passing says by which lifts, and a group never has a word its muscles lack', () => {
  const m = muscleStrength(climb(100, 4), ctx, LAST(T));
  assert.deepEqual([m.passing.get('triceps'), m.waiting.get('triceps')], [['bench'], undefined]);
  // Left and right on days of their own: neither side has a line, so nor has the group.
  const s = [27, 18, 9, 0].map((ago, i) => session(ago, { curl: [[{ load: 20 + i, reps: 5 }, i % 2 ? 'left' : 'right']] }));
  const arms = muscleStrength(s, ctx, LAST(T));
  assert.deepEqual([arms.groups.size, arms.muscles.size, arms.waiting.get('biceps')!.map((w) => w.side).sort()], [0, 0, ['left', 'right']]);
});

test('three workouts can show a fall as well as a rise', () => {
  const up = muscleStrength([18, 9, 0].map((ago, i) => session(ago, { bench: [[{ load: 60 + 20 * i, reps: 5 }]] })), ctx, LAST(T));
  const down = muscleStrength([18, 9, 0].map((ago, i) => session(ago, { bench: [[{ load: 100 - 20 * i, reps: 5 }]] })), ctx, LAST(T));
  assert.ok(up.groups.get('chest')!.up > 0.9);
  assert.ok(down.groups.get('chest')!.up < 0.25);
});

test('a fall seen at every workout is no light week, however close together', () => {
  const go = (by: number) => liftLine([15, 11, 8, 4, 0].map((ago, i) => pt(ago, 100 + by * i)), T);
  const [down, up] = [go(-3), go(3)];
  assert.ok(isLine(down) && isLine(up) && down.change < 0 && up.change > 0);
});

test('both sides of a lift are one lift to its group: no surer than either, and a side each goes its way', () => {
  const sets = (l: number, r: number): SetOf[] => [[{ load: l, reps: 5 }, 'left'], [{ load: r, reps: 5 }, 'right']];
  const same = muscleStrength([27, 20, 13, 6, 0].map((ago, i) => session(ago, { pullup: sets(20 + i, 20 + i) })), ctx, LAST(T));
  const lat = same.muscles.get('latissimus-dorsi')!;
  assert.ok(Math.abs(same.groups.get('lats')!.up - lat.left!.up) < 1e-9, `${same.groups.get('lats')!.up} and ${lat.left!.up}`);
  assert.deepEqual(same.groups.get('lats')!.lifts.map((l) => l.side), ['left', 'right']);
  const apart = muscleStrength([27, 20, 13, 6, 0].map((ago, i) => session(ago, { curl: sets(20 + 2 * i, 28 - 2 * i) })), ctx, LAST(T));
  assert.equal(verdictOf(apart.groups.get('biceps')!.up), 'unclear');
});

test('a lift that is only lower lately promises no day', () => {
  assert.equal(muscleStrength([20, 13, 0].map((ago, i) => session(ago, { bench: [[{ load: [100, 100, 80][i]!, reps: 5 }]] })), ctx, LAST(T)).first, null);
});

test('a first day is never promised from a workout that will have left the range', () => {
  assert.equal(muscleStrength([session(27, { bench: [[{ load: 100, reps: 5 }]] })], ctx, LAST(T)).first, null);
  assert.equal(muscleStrength([session(27, { bench: [[{ load: 100, reps: 5 }]] })], ctx, LAST(T, 84)).first, addDays(T, 1));
});

test('each side goes by its own sets', () => {
  const s = [28, 21, 14, 7, 0].map((ago, i) => session(ago, { curl: [[{ load: 20 + 2 * i, reps: 5 }, 'left'], [{ load: 20 - 1.5 * i, reps: 5 }, 'right']] }));
  const arm = [...muscleStrength(s, ctx, LAST(T)).muscles.values()][0]!;
  assert.ok(arm.left!.up > 0.9 && arm.right!.up < 0.1);
});

test('day one: nothing coloured, why not, and the first day a colour can come', () => {
  assert.deepEqual([...muscleStrength([], ctx, LAST(T)).muscles], []);
  const one = muscleStrength([session(0, { bench: [[{ load: 100, reps: 5 }]] })], ctx, LAST(T));
  assert.equal(one.groups.size, 0);
  assert.equal(one.first, addDays(T, 15));
  assert.deepEqual(one.waiting.get('chest')!.map((w) => [w.exerciseId, w.why, w.workouts]), [['bench', 'few', 1]]);
  // Long enough already: the next workout can be the third.
  assert.equal(muscleStrength([session(20, { bench: [[{ load: 100, reps: 5 }]] }), session(3, { bench: [[{ load: 100, reps: 5 }]] })], ctx, LAST(T)).first, T);
  // The first day it names does bring one.
  const on = addDays(T, 15);
  const then = [session(0, { bench: [[{ load: 100, reps: 5 }]] }), session(-7, { bench: [[{ load: 102, reps: 5 }]] }), session(-15, { bench: [[{ load: 104, reps: 5 }]] })];
  assert.ok(muscleStrength(then, ctx, LAST(on)).groups.has('chest'));
});
