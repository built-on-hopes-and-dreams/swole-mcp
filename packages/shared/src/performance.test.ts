import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNTED_BY_DEFAULT } from './set-types.ts';
import { Board, exerciseSeries, factsOrLogged, perfMetricsFor, rankWorkout, setPerformance, workoutEntries, type PerfEntry, type PerfFacts } from './performance.ts';
import { summarizeExercise } from './exercise-stats.ts';
import type { Workout } from './workout.ts';

let n = 0;
const set = (values: Record<string, number>, opts: { done?: boolean; type?: string } = {}) => ({
  id: `s${++n}`,
  type: opts.type ?? 'main',
  values,
  restSec: null,
  note: '',
  doneAt: opts.done === false ? null : `2026-12-01T10:${String(n % 60).padStart(2, '0')}:00.000Z`,
}) as Workout['exercises'][number]['sets'][number];

function workout(day: number, exerciseId: string, metrics: string[], sets: ReturnType<typeof set>[], bodyMassKg: number | null = null): Workout {
  const at = `2026-11-${String(day).padStart(2, '0')}T10:00:00.000Z`;
  return {
    id: `w${day}`, name: `Day ${day}`, templateId: null, templateVersion: null, bodyMassWeighInId: null, scheduled: null, records: [], startedAt: at, endedAt: at, note: '', bodyMassKg, audience: 'default', companions: [], updatedAt: at,
    exercises: [{ id: `i${day}`, exerciseId, name: exerciseId, metrics, setTypes: ['main'], display: {}, note: '', sets } as unknown as Workout['exercises'][number]],
  };
}

const bench: PerfFacts = { metrics: ['load', 'reps'], bodyFraction: 0 };
const lookup = (f: PerfFacts) => () => f;

test('metrics follow the columns, never the name', () => {
  const ids = (f: PerfFacts) => perfMetricsFor(f).map((d) => d.id);
  assert.deepEqual(ids(bench), ['e1rm', 'heaviest', 'set_volume', 'reps_at_weight', 'session_volume']);
  // Push-up: body only.
  assert.deepEqual(ids({ metrics: ['reps'], bodyFraction: 0.65 }), ['e1rm', 'set_volume', 'reps', 'session_volume', 'session_reps']);
  // Assisted pull-up.
  assert.deepEqual(ids({ metrics: ['assistance', 'reps'], bodyFraction: 1 }), ['e1rm', 'least_assistance', 'set_volume', 'reps_at_weight', 'session_volume']);
  // A run: pace derived from distance and time.
  assert.deepEqual(ids({ metrics: ['distance', 'duration'], bodyFraction: 0 }), ['distance', 'duration', 'pace', 'session_distance', 'session_time']);
  assert.deepEqual(ids({ metrics: ['duration'], bodyFraction: 0 }), ['duration', 'session_time']);
});

test('set values: e1RM counts body and added weight, pace is time per distance', () => {
  const v = (values: Record<string, number>, f: PerfFacts, bm: number | null = 80) => Object.fromEntries(setPerformance(values, f, bm).map((p) => [p.metric, p.value]));
  const b = v({ load: 100, reps: 5 }, bench);
  assert.equal(Math.round(b.e1rm! * 10) / 10, 116.7);
  assert.equal(b.heaviest, 100);
  assert.equal(b.set_volume, 500);
  assert.equal(b.reps_at_weight, 5);
  // Weighted pull-up: 80 kg body + 20 kg added, 3 reps.
  const p = v({ added_load: 20, reps: 3 }, { metrics: ['added_load', 'reps'], bodyFraction: 1 });
  assert.equal(p.set_volume, 300);
  assert.equal(p.heaviest, 20);
  // Bodyweight move with no known body mass: no load-based metric, but reps still count.
  assert.deepEqual(Object.keys(v({ reps: 20 }, { metrics: ['reps'], bodyFraction: 0.65 }, null)), ['reps']);
  // 5 km in 25 min.
  assert.equal(v({ distance: 5000, duration: 1500 }, { metrics: ['distance', 'duration'], bodyFraction: 0 }).pace, 0.3);
  // Zero reps lifts nothing.
  assert.deepEqual(v({ load: 100, reps: 0 }, bench), {});
});

test('a medal is a new value in the top 3; repeating a value earns none', () => {
  const board = new Board(
    [100, 97.5, 95, 90].map((value): PerfEntry => ({ metric: 'heaviest', group: '', value, workoutId: 'x', at: 'x', exerciseInstanceId: 'x', setId: 'x' })),
  );
  assert.deepEqual(board.rank('heaviest', '', 102.5), { rank: 1, tie: false });
  assert.deepEqual(board.rank('heaviest', '', 98), { rank: 2, tie: false });
  assert.deepEqual(board.rank('heaviest', '', 100), { rank: 1, tie: true });
  assert.deepEqual(board.rank('heaviest', '', 92.5), { rank: 4, tie: false });
  // Lower is better for pace.
  const pace = new Board([0.3, 0.32].map((value): PerfEntry => ({ metric: 'pace', group: '', value, workoutId: 'x', at: 'x', exerciseInstanceId: 'x', setId: 'x' })));
  assert.equal(pace.rank('pace', '', 0.29).rank, 1);
  assert.equal(pace.rank('pace', '', 0.31).rank, 2);
});

test('rankWorkout: medals against earlier workouts, then earlier sets of the same workout', () => {
  const history = [workout(1, 'bench', ['load', 'reps'], [set({ load: 100, reps: 5 }), set({ load: 90, reps: 8 })])];
  const entries = (id: string) => (id === 'bench' ? history.flatMap((w) => workoutEntries(w, 'bench', bench, null, COUNTED_BY_DEFAULT)) : []);
  const s1 = set({ load: 105, reps: 5 }); // new heaviest and e1RM: gold
  const s2 = set({ load: 105, reps: 5 }); // same again: ties s1, no medal
  const s3 = set({ load: 60, reps: 5 }, { type: 'warmup' }); // warm-up: not ranked
  const s4 = set({ load: 102.5, reps: 3 }); // heaviest: 2nd behind 105, silver
  const today = workout(2, 'bench', ['load', 'reps'], [s1, s2, s3, s4]);
  const r = rankWorkout(today, entries, factsOrLogged(lookup(bench)), null, COUNTED_BY_DEFAULT);
  const medal = (setId: string, metric: string) => r.sets.get(setId)?.find((x) => x.metric === metric)?.medal ?? null;
  assert.equal(medal(s1.id, 'heaviest'), 1);
  assert.equal(medal(s1.id, 'e1rm'), 1);
  assert.equal(medal(s2.id, 'heaviest'), null);
  assert.equal(r.sets.has(s3.id), false);
  assert.equal(medal(s4.id, 'heaviest'), 2);
  // Reps at 105 kg: first time at that weight, nothing to beat.
  assert.equal(medal(s1.id, 'reps_at_weight'), null);
  // Session volume 1357.5 beats 1220: gold, on no set.
  const session = r.sessions.get('bench')!.ranks.find((x) => x.metric === 'session_volume')!;
  assert.equal(session.medal, 1);
  assert.ok(r.records.some((x) => x.kind === 'session_volume' && x.setId === null && x.rank === 1));
  // Unticking s1 (the live workout changes): s2 now takes its place.
  const undone = { ...today, exercises: [{ ...today.exercises[0]!, sets: [{ ...s1, doneAt: null }, s2, s3, s4] }] };
  const r2 = rankWorkout(undone, entries, factsOrLogged(lookup(bench)), null, COUNTED_BY_DEFAULT);
  assert.equal(r2.sets.has(s1.id), false);
  assert.equal(r2.sets.get(s2.id)!.find((x) => x.metric === 'heaviest')!.medal, 1);
});

test("rankWorkout: an exercise's first session earns no medals", () => {
  const today = workout(1, 'bench', ['load', 'reps'], [set({ load: 60, reps: 8 }), set({ load: 70, reps: 8 })]);
  const r = rankWorkout(today, () => [], factsOrLogged(lookup(bench)), null, COUNTED_BY_DEFAULT);
  assert.equal(r.records.length, 0);
  assert.equal(r.sets.size, 2);
});

test('rankWorkout: a value worse than every earlier one earns no medal, even in the top 3', () => {
  // One earlier session: a lighter set now ranks 2nd of 2, but beats nothing.
  const history = [workout(1, 'bench', ['load', 'reps'], [set({ load: 100, reps: 5 })])];
  const entries = (id: string) => (id === 'bench' ? history.flatMap((w) => workoutEntries(w, 'bench', bench, null, COUNTED_BY_DEFAULT)) : []);
  const light = set({ load: 80, reps: 5 });
  const r = rankWorkout(workout(2, 'bench', ['load', 'reps'], [light]), entries, factsOrLogged(lookup(bench)), null, COUNTED_BY_DEFAULT);
  const heaviest = r.sets.get(light.id)!.find((x) => x.metric === 'heaviest')!;
  assert.equal(heaviest.rank, 2);
  assert.equal(heaviest.medal, null);
  // The session total (400 < 500) is worse than the only earlier one too.
  assert.equal(r.sessions.get('bench')!.ranks.find((x) => x.metric === 'session_volume')!.medal, null);
  assert.equal(r.records.length, 0);
});

test("rankWorkout: climbing through today's own lighter sets earns nothing until it beats an earlier workout", () => {
  const history = [workout(1, 'bench', ['load', 'reps'], [set({ load: 100, reps: 5 })])];
  const entries = (id: string) => (id === 'bench' ? history.flatMap((w) => workoutEntries(w, 'bench', bench, null, COUNTED_BY_DEFAULT)) : []);
  const ramp = [set({ load: 60, reps: 5 }), set({ load: 80, reps: 5 }), set({ load: 90, reps: 5 }), set({ load: 105, reps: 5 })];
  const r = rankWorkout(workout(2, 'bench', ['load', 'reps'], ramp), entries, factsOrLogged(lookup(bench)), null, COUNTED_BY_DEFAULT);
  const heaviest = ramp.map((s) => r.sets.get(s.id)!.find((x) => x.metric === 'heaviest')!);
  // 80 and 90 place 3rd and 2nd among {100, 60, 80}, but beat only today's sets.
  assert.deepEqual(heaviest.map((x) => x.rank), [2, 2, 2, 1]);
  assert.deepEqual(heaviest.map((x) => x.medal), [null, null, null, 1]);
});

test('Board: built by sorting gives the same ranks as adding one by one', () => {
  const values = [5, 9, 9, 1, 7, 3, 7, 10, 2];
  const entries = values.map((value) => ({ metric: 'heaviest', group: '', value }) as PerfEntry);
  const built = new Board(entries);
  const added = new Board();
  for (const e of entries) added.add(e);
  for (const v of [0, 1, 4, 7, 9, 10, 11]) assert.deepEqual(built.rank('heaviest', '', v), added.rank('heaviest', '', v));
  assert.equal(built.size('heaviest'), 7);
  const copy = built.clone();
  copy.add({ metric: 'heaviest', group: '', value: 12 });
  assert.equal(built.size('heaviest'), 7);
  assert.equal(copy.rank('heaviest', '', 10).rank, 2);
  // Lower is better for pace: the list sorts the other way.
  const pace = new Board([0.3, 0.25, 0.35].map((value) => ({ metric: 'pace', group: '', value }) as PerfEntry));
  assert.deepEqual(pace.rank('pace', '', 0.26), { rank: 2, tie: false });
  assert.equal(pace.beats('pace', '', 0.36), false);
  assert.equal(pace.beats('pace', '', 0.3), true);
});

test('series: one point per session, current, best and the top 3 with first holders', () => {
  const ws = [
    workout(1, 'bench', ['load', 'reps'], [set({ load: 100, reps: 5 })]),
    workout(2, 'bench', ['load', 'reps'], [set({ load: 110, reps: 3 }), set({ load: 100, reps: 5 })]),
    workout(3, 'bench', ['load', 'reps'], [set({ load: 105, reps: 1 })]),
    workout(4, 'bench', ['load', 'reps'], [set({ load: 110, reps: 1 })]),
  ];
  const series = exerciseSeries(ws, 'bench', lookup(bench), null, COUNTED_BY_DEFAULT);
  const heaviest = series.find((s) => s.metric === 'heaviest')!;
  assert.deepEqual(heaviest.points.map((p) => p.value), [100, 110, 105, 110]);
  assert.equal(heaviest.current.workoutId, 'w4');
  assert.equal(heaviest.best.workoutId, 'w2', 'the earliest of tied bests');
  assert.deepEqual(heaviest.top.map((p) => [p.value, p.workoutId, p.medal]), [[110, 'w2', 1], [105, 'w3', 2], [100, 'w1', 3]]);
  assert.equal(series.some((s) => s.metric === 'reps_at_weight'), false, 'grouped boards are not charted');
});

test('summary counts one medal per set (its best), from the records the finished workouts stored', () => {
  const w1 = workout(1, 'bench', ['load', 'reps'], [set({ load: 100, reps: 5 })]);
  const w2 = { ...workout(2, 'bench', ['load', 'reps'], [set({ load: 105, reps: 5 })]), records: [
    { exerciseInstanceId: 'i2', setId: 's', exerciseId: 'bench', kind: 'e1rm', value: 1, rank: 1 },
    { exerciseInstanceId: 'i2', setId: 's', exerciseId: 'bench', kind: 'heaviest', value: 1, rank: 2 },
    { exerciseInstanceId: 'i2', setId: 't', exerciseId: 'bench', kind: 'heaviest', value: 1, rank: 2 },
    { exerciseInstanceId: 'i2', setId: null, exerciseId: 'bench', kind: 'session_volume', value: 1, rank: 3 },
    { exerciseInstanceId: 'x', setId: 's', exerciseId: 'squat', kind: 'e1rm', value: 1, rank: 1 },
  ] };
  const s = summarizeExercise('bench', [w1, w2], bench, null, COUNTED_BY_DEFAULT);
  // Set s: gold (its silver heaviest is the same PR). Set t: silver. The session total: bronze.
  assert.deepEqual(s.medals, { gold: 1, silver: 1, bronze: 1 });
  assert.equal(s.lastMedal, 1);
  assert.equal(summarizeExercise('bench', [w2, { ...w1, startedAt: '2026-11-09T10:00:00.000Z' }], bench, null, COUNTED_BY_DEFAULT).lastMedal, null);
});
