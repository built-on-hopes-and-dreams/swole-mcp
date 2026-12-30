import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../calendar.ts';
import { composition, dailyWeights, trendChange, weightAt, weightRate, weightTrend, type DayWeight } from './trend.ts';
import { navyBodyFat } from './navy.ts';
import { rng, studentTQuantile, circularSdMin, circularMeanMin, clockDiffMin, fitLine } from '../stats.ts';
import { preferredSleep, preferredWeighIns } from '../sources.ts';

const close = (a: number, b: number, eps: number) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b} (±${eps})`);

test('stats: t quantiles, line fit, circular clock times', () => {
  close(studentTQuantile(0.9, 10), 1.3722, 1e-3);
  close(studentTQuantile(0.975, 5), 2.5706, 1e-3);
  close(studentTQuantile(0.9, 1e6), 1.2816, 1e-3);
  const f = fitLine([0, 1, 2, 3].map((x) => ({ x, y: 2 + 3 * x })));
  close(f.slope, 3, 1e-12);
  close(f.intercept, 2, 1e-12);
  // 23:30 and 00:30 average to midnight and are 30 min from it, not 11.5 h.
  close(clockDiffMin(circularMeanMin([23 * 60 + 30, 30]), 0), 0, 1e-6);
  assert.ok(circularSdMin([23 * 60 + 30, 30]) < 45);
  close(clockDiffMin(30, 1410), 60, 1e-9);
});

test('each day counts its first weigh-in', () => {
  const d = dailyWeights([
    { day: '2026-12-01', at: '2026-12-01T09:00:00+05:30', massKg: 81 },
    { day: '2026-12-01', at: '2026-12-01T07:00:00+05:30', massKg: 80 },
    { day: '2026-11-30', at: '2026-11-30T07:00:00+05:30', massKg: 80.5 },
  ]);
  assert.deepEqual(d, [
    { day: '2026-11-30', massKg: 80.5 },
    { day: '2026-12-01', massKg: 80 },
  ]);
});

test('trend: gap-adjusted smoothing, and a 1.5 kg spike moves it at most 0.2 kg (B-1)', () => {
  const flat: DayWeight[] = Array.from({ length: 30 }, (_, i) => ({ day: addDays('2026-11-01', i), massKg: 80 }));
  flat[20] = { ...flat[20]!, massKg: 81.5 };
  const t = weightTrend(flat);
  assert.ok(Math.max(...t.map((x) => x.trendKg)) - 80 <= 0.2);
  // A 7-day gap weighs the next weigh-in as 7 daily ones would: 1 − 0.9^7.
  const g = weightTrend([
    { day: '2026-11-01', massKg: 80 },
    { day: '2026-11-08', massKg: 81 },
  ]);
  close(g[1]!.trendKg, 80 + (1 - 0.9 ** 7), 1e-12);
  close(trendChange(g, '2026-11-01')!, 1 - 0.9 ** 7, 1e-12);
  // Since a day: from the first weigh-in on or after it, whether or not an older one is at hand.
  const later = weightTrend([{ day: '2026-10-01', massKg: 70 }, { day: '2026-11-03', massKg: 80 }, { day: '2026-11-04', massKg: 79 }]);
  close(trendChange(later, '2026-11-01')!, trendChange(later.slice(1), '2026-11-01')!, 1e-12);
  assert.equal(trendChange(later, '2026-11-04'), null, 'one weigh-in is no change');
});

test('B-1 acceptance: rate accuracy and interval coverage on simulated weigh-ins (true −0.5 kg/week, SD 0.5)', () => {
  const runs = 400;
  let in28 = 0;
  let in14 = 0;
  let covered28 = 0;
  let covered14 = 0;
  const r = rng(20261219);
  for (let k = 0; k < runs; k++) {
    const days: DayWeight[] = Array.from({ length: 28 }, (_, i) => ({ day: addDays('2026-11-01', i), massKg: 85 - (0.5 / 7) * i + r.normal(0, 0.5) }));
    const end = days[27]!.day;
    const r28 = weightRate(days, end, 28)!;
    const r14 = weightRate(days, end, 14)!;
    if (Math.abs(r28.kgPerWeek + 0.5) <= 0.15) in28++;
    if (Math.abs(r14.kgPerWeek + 0.5) <= 0.4) in14++;
    if (r28.lowKgPerWeek <= -0.5 && -0.5 <= r28.highKgPerWeek) covered28++;
    if (r14.lowKgPerWeek <= -0.5 && -0.5 <= r14.highKgPerWeek) covered14++;
  }
  assert.ok(in28 / runs >= 0.9, `28-day within ±0.15: ${in28 / runs}`);
  assert.ok(in14 / runs >= 0.9, `14-day within ±0.4: ${in14 / runs}`);
  assert.ok(covered28 / runs >= 0.8 && covered14 / runs >= 0.8, `coverage ${covered28 / runs} ${covered14 / runs}`);
});

test('rate needs enough weigh-in days; weight at a time; composition', () => {
  assert.equal(weightRate([{ day: '2026-11-01', massKg: 80 }], '2026-11-01'), null);
  const pts = [
    { at: '2026-12-01T07:00:00Z', id: 'a' },
    { at: '2026-12-03T07:00:00Z', id: 'b' },
  ];
  assert.equal(weightAt(pts, '2026-12-02T10:00:00Z')!.id, 'a');
  assert.equal(weightAt(pts, '2026-11-30T10:00:00Z'), null);
  assert.deepEqual(composition(80, 0.2), { leanKg: 64, fatKg: 16 });
});

test('Navy estimate by basis (Hodgdon & Beckett 1984, inches form)', () => {
  // Male: neck 15 in, waist 34 in, height 70 in → 86.010·log10(19) − 70.041·log10(70) + 36.76.
  const male = navyBodyFat({ basis: 'male', heightM: 70 * 0.0254, neckM: 15 * 0.0254, waistM: 34 * 0.0254 })!;
  close(male, (86.01 * Math.log10(19) - 70.041 * Math.log10(70) + 36.76) / 100, 1e-12);
  // Female needs hips; the waist is the narrowest.
  assert.equal(navyBodyFat({ basis: 'female', heightM: 1.65, neckM: 0.33, waistM: 0.7 }), null);
  const female = navyBodyFat({ basis: 'female', heightM: 65 * 0.0254, neckM: 13 * 0.0254, waistM: 28 * 0.0254, hipsM: 38 * 0.0254 })!;
  close(female, (163.205 * Math.log10(53) - 97.684 * Math.log10(65) - 78.387) / 100, 1e-12);
  assert.equal(navyBodyFat({ basis: 'male', heightM: 1.8, neckM: 0.4, waistM: 0.39 }), null);
});

test('source preference: one weigh-in per step on the scale, one night per sleep', () => {
  const rank = { preferred: null, linked: ['scale-app', 'manual'] };
  const w = preferredWeighIns(
    [
      { id: 1, sourceId: 'manual', at: '2026-12-01T07:00:00Z' },
      { id: 2, sourceId: 'scale-app', at: '2026-12-01T07:03:00Z' },
      { id: 3, sourceId: 'manual', at: '2026-12-01T19:00:00Z' },
    ],
    rank,
  );
  assert.deepEqual(w.shown.map((x) => x.id), [2, 3]);
  const picked = preferredWeighIns([{ id: 1, sourceId: 'manual', at: '2026-12-01T07:00:00Z' }, { id: 2, sourceId: 'scale-app', at: '2026-12-01T07:03:00Z' }], { preferred: 'manual', linked: rank.linked });
  assert.deepEqual(picked.shown.map((x) => x.id), [1]);
  const s = preferredSleep(
    [
      { id: 'watch', sourceId: 'w', startAt: '2026-12-01T17:00:00Z', endAt: '2026-12-02T01:00:00Z' },
      { id: 'ring', sourceId: 'r', startAt: '2026-12-01T17:30:00Z', endAt: '2026-12-02T01:30:00Z' },
      { id: 'nap', sourceId: 'r', startAt: '2026-12-02T08:00:00Z', endAt: '2026-12-02T08:30:00Z' },
    ],
    { preferred: 'r', linked: ['w', 'r'] },
  );
  assert.deepEqual(s.shown.map((x) => x.id), ['ring', 'nap']);
});
