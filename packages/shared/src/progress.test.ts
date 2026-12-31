// Progress over weeks (lifestyle 2.9): weeks ending on the last day, diet weeks with only complete days
// counted, protein per kg of the trend weight, sleep weeks from the preferred main nights, relative
// strength from each workout's own body weight, session changes and the comparison only with enough
// sessions each side.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNTED_BY_DEFAULT } from './set-types.ts';
import { MUSCLE_TOP_LEVEL_GROUP_IDS } from './muscles/taxonomy.ts';
import { SLEEP } from './lifestyle-constants.ts';
import { relativeSeries, sessionChanges, sleepVsPerformance, trainingFocus, trendOn, weeklyDiet, weeklySleep, weeklyTraining, weeksEnding, type TrainingSession } from './progress.ts';
import type { ExerciseFacts, StatContext, Workout } from './workout.ts';

test('weeks end on the last day shown, oldest first, whole', () => {
  assert.deepEqual(weeksEnding('2026-12-20', 2), [
    { from: '2026-12-07', to: '2026-12-13' },
    { from: '2026-12-14', to: '2026-12-20' },
  ]);
});

test('diet weeks: intake and target of complete days only, protein per kg of the trend at the week’s end, steps of the whole days with a count, not today\'s so far', () => {
  const day = (d: string, complete: boolean, energyJ: number, steps: number | null) => ({ day: d, complete, energyJ, proteinG: 160, targetEnergyJ: complete ? 10_000_000 : null, steps });
  const [w] = weeklyDiet(
    [day('2026-12-14', true, 9_000_000, 8000), day('2026-12-15', false, 2_000_000, null), day('2026-12-16', true, 11_000_000, 10000), day('2026-12-20', false, 0, 300)],
    weeksEnding('2026-12-20', 1),
    trendOn([{ day: '2026-12-10', trendKg: 81 }, { day: '2026-12-19', trendKg: 80 }]),
    '2026-12-20',
  );
  assert.deepEqual([w!.completeDays, w!.intakeJ, w!.targetJ, w!.proteinPerKg, w!.steps, w!.stepDays], [2, 10_000_000, 10_000_000, 2, 9000, 2]);
  assert.equal(trendOn([{ day: '2026-12-10', trendKg: 81 }])('2026-12-09'), null, 'no trend before the first weigh-in');
});

test('sleep weeks: only the preferred main nights count for efficiency, regularity and HRV', () => {
  const n = (day: string, mid: number, eff: number, hrv: number | null, shown = true) => ({ day, isMain: true, shown, metrics: { efficiency: eff, midpointMin: mid }, vitals: hrv ? [{ vitalId: 'hrv_rmssd', value: hrv }] : [] });
  const [w] = weeklySleep([n('2026-12-15', 180, 0.9, 60), n('2026-12-16', 200, 0.8, 70), n('2026-12-16', 600, 0.1, 5, false)], [{ day: '2026-12-15', totalSleepS: 7 * 3600 }, { day: '2026-12-16', totalSleepS: 8 * 3600 }], weeksEnding('2026-12-20', 1));
  assert.equal(w!.totalSleepS, 7.5 * 3600);
  assert.ok(Math.abs(w!.efficiency! - 0.85) < 1e-9);
  assert.equal(w!.hrvMs, 65);
  assert.ok(w!.midpointSdMin! > 0 && w!.midpointSdMin! < 20);
  assert.equal(w!.nights, 2);
});

test('relative strength uses each workout’s own body weight and leaves out a workout with none', () => {
  const rs = relativeSeries(
    [
      { workoutId: 'a', at: '2026-12-01T10:00:00Z', value: 120 },
      { workoutId: 'b', at: '2026-12-08T10:00:00Z', value: 125 },
    ],
    (w) => (w === 'a' ? 80 : null),
  );
  assert.deepEqual(rs, [{ workoutId: 'a', at: '2026-12-01T10:00:00Z', value: 1.5 }]);
});

test('session changes against each lift’s previous session, averaged over the lifts; the night before; the comparison needs enough sessions', () => {
  const squat = [100, 102, 101, 104].map((v, i) => ({ workoutId: `w${i}`, at: `2026-12-0${i + 1}T10:00:00Z`, value: v }));
  const bench = [80, 80].map((v, i) => ({ workoutId: `w${i + 2}`, at: `2026-12-0${i + 3}T10:00:00Z`, value: v }));
  const ch = sessionChanges([squat, bench]);
  assert.equal(ch.has('w0'), false, 'a first session has nothing to compare with');
  assert.ok(Math.abs(ch.get('w1')! - 0.02) < 1e-9);
  assert.ok(Math.abs(ch.get('w3')! - (104 / 101 - 1 + 0) / 2) < 1e-9, 'squat up, bench level: their mean');
  const sessions = [...ch.keys()].map((w, i) => ({ workoutId: w, day: `2026-12-0${i + 2}` }));
  const few = sleepVsPerformance(sessions, ch, () => 6 * 3600, 8 * 3600);
  assert.equal(few.points.length, 3);
  assert.equal(few.comparison, null, 'too few sessions to compare');
  const many = new Map<string, number>();
  const days: { workoutId: string; day: string }[] = [];
  for (let i = 0; i < SLEEP.compareMinEach * 2; i++) {
    many.set(`s${i}`, i % 2 ? 0.02 : -0.01);
    days.push({ workoutId: `s${i}`, day: `d${i}` });
  }
  const cmp = sleepVsPerformance(days, many, (d) => (Number(d.slice(1)) % 2 ? 8 * 3600 : 6 * 3600), 8 * 3600).comparison!;
  assert.deepEqual([cmp.short.n, cmp.rested.n], [SLEEP.compareMinEach, SLEEP.compareMinEach]);
  assert.ok(cmp.short.mean < cmp.rested.mean);
});

// ── Workouts analysis (X-3) ───────────────────────────────────────────────────

const trainSet = (values: Record<string, number>, done = true, type = 'main') =>
  ({ id: crypto.randomUUID(), type, values, doneAt: done ? '2026-12-01T10:10:00.000Z' : null }) as Workout['exercises'][number]['sets'][number];
function session(day: string, exercises: [string, ReturnType<typeof trainSet>[]][], minutes = 60, records = 0): TrainingSession {
  const at = `${day}T10:00:00.000Z`;
  const workout = {
    id: crypto.randomUUID(), name: 'W', templateId: null, templateVersion: null, bodyMassWeighInId: null, scheduled: null,
    // Each PR is one set that beat three bests, as a bench set does with its weight, e1RM and volume.
    records: Array.from({ length: records * 3 }, (_, i) => ({ exerciseInstanceId: 'e', setId: `s${Math.floor(i / 3)}`, exerciseId: 'bench', metric: `m${i % 3}`, value: 1, rank: 1 }) as unknown as Workout['records'][number]),
    startedAt: at, endedAt: new Date(Date.parse(at) + minutes * 60_000).toISOString(), note: '', bodyMassKg: 80, audience: 'default', companions: [], updatedAt: at,
    exercises: exercises.map(([exerciseId, sets]) => ({ id: crypto.randomUUID(), exerciseId, name: exerciseId, metrics: ['load', 'reps'], setTypes: ['main'], display: {}, note: '', sets }) as unknown as Workout['exercises'][number]),
  } as Workout;
  return { day, workout };
}
const facts: Record<string, ExerciseFacts> = {
  bench: { muscles: [{ slug: 'chest', share: 0.7 }, { slug: 'triceps', share: 0.3 }], bodyFraction: 0 },
  squat: { muscles: [{ slug: 'quads', share: 1 }], bodyFraction: 0 },
};
const ctx = (w: Workout): StatContext => ({ facts: (id) => facts[id], bodyMassKg: w.bodyMassKg, counted: COUNTED_BY_DEFAULT });

test('weekly training: sessions, counted sets, volume, length and PRs per week, as the recap counts them', () => {
  const weeks = weeksEnding('2026-12-14', 2);
  const sessions = [
    session('2026-12-02', [['bench', [trainSet({ load: 100, reps: 5 }), trainSet({ load: 60, reps: 10 }, true, 'warmup'), trainSet({ load: 200, reps: 1 }, false)]], ['plank', [trainSet({ duration: 60 }), trainSet({ duration: 45 }, false)]]], 50, 1),
    session('2026-12-09', [['bench', [trainSet({ load: 100, reps: 5 })]], ['squat', [trainSet({ load: 140, reps: 5 }), trainSet({ load: 140, reps: 5 })]], ['run', [trainSet({ duration: 1200, distance: 3000 })]]], 70),
    session('2026-12-12', [['squat', [trainSet({ load: 150, reps: 3 })]]], 30, 2),
    session('2026-11-20', [['squat', [trainSet({ load: 150, reps: 3 })]]]),
  ];
  const w = weeklyTraining(sessions, weeks, ctx);
  assert.deepEqual(
    w.map((x) => [x.from, x.to, x.sessions, x.sets, x.volumeKg, x.durationMs, x.prs]),
    [
      ['2026-12-01', '2026-12-07', 1, 2, 500, 50 * 60_000, 1],
      ['2026-12-08', '2026-12-14', 2, 5, 500 + 1400 + 450, 100 * 60_000, 2],
    ],
    'a set that beat three bests is one PR; warm-ups and undone sets count nowhere; the length is start to finish; a session outside the weeks is left out',
  );
});

test('training focus: the muscle stimulus summed over the range by group, as shares of the whole', () => {
  const sessions = [session('2026-12-09', [['bench', [trainSet({ load: 100, reps: 10 })]], ['squat', [trainSet({ load: 100, reps: 10 })]]])];
  const f = trainingFocus(sessions, ctx);
  const total = f.reduce((a, g) => a + g.share, 0);
  assert.ok(Math.abs(total - 1) < 1e-9);
  assert.deepEqual(f.map((g) => g.share).slice().sort((a, b) => b - a), f.map((g) => g.share), 'biggest first');
  assert.equal(f[0]!.share, 0.5, 'the squat’s whole volume on one group');
  assert.deepEqual(f.map((g) => g.groupId).sort(), [...MUSCLE_TOP_LEVEL_GROUP_IDS].sort(), 'every group once, also those with no work');
  assert.deepEqual(trainingFocus([], ctx), []);
});
