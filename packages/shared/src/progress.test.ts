// Progress over weeks (lifestyle 2.9): weeks ending on the last day, diet weeks with only complete days
// counted, protein per kg of the trend weight, sleep weeks from the preferred main nights, relative
// strength from each workout's own body weight, session changes and the comparison only with enough
// sessions each side.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SLEEP } from './lifestyle-constants.ts';
import { relativeSeries, sessionChanges, sleepVsPerformance, trendOn, weeklyDiet, weeklySleep, weeksEnding } from './progress.ts';

test('weeks end on the last day shown, oldest first, whole', () => {
  assert.deepEqual(weeksEnding('2026-12-20', 2), [
    { from: '2026-12-07', to: '2026-12-13' },
    { from: '2026-12-14', to: '2026-12-20' },
  ]);
});

test('diet weeks: intake and target of complete days only, protein per kg of the trend at the week’s end, steps of days with a count', () => {
  const day = (d: string, complete: boolean, energyJ: number, steps: number | null) => ({ day: d, complete, energyJ, proteinG: 160, targetEnergyJ: complete ? 10_000_000 : null, steps });
  const [w] = weeklyDiet(
    [day('2026-12-14', true, 9_000_000, 8000), day('2026-12-15', false, 2_000_000, null), day('2026-12-16', true, 11_000_000, 10000)],
    weeksEnding('2026-12-20', 1),
    trendOn([{ day: '2026-12-10', trendKg: 81 }, { day: '2026-12-19', trendKg: 80 }]),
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
