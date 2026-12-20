import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  automaticTags,
  averageSleep,
  baseline,
  chooseMain,
  compareTag,
  dailyTotals,
  effectiveTags,
  manualPrefill,
  nightMetrics,
  proposedNeedS,
  regularity,
  sleepDebt,
  phillipsSri,
  sleepRegularityIndex,
  socialJetLag,
  withTravel,
  type Segment,
  type SleepBlock,
} from './metrics.ts';
import { addDays } from '../calendar.ts';

const close = (a: number, b: number, eps: number) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b} (±${eps})`);
const IST = 330;

function block(o: Partial<SleepBlock> & { day: string; startAt: string; endAt: string }): SleepBlock {
  return {
    id: o.id ?? `${o.day}-${o.startAt}`,
    startOffsetMin: IST,
    endOffsetMin: IST,
    isMain: true,
    inBedAt: null,
    outOfBedAt: null,
    reported: { trySleepAt: null, awakenings: null, awakeS: null },
    segments: [{ start: o.startAt, end: o.endAt, stage: 'asleep' }],
    vitals: {},
    sourceId: 'manual',
    manual: true,
    ...o,
  };
}

/** A night falling asleep at local `startH` (hours after midnight, may be 23.5) for `hours`, waking on `day`. */
function night(day: string, startH: number, hours: number, extra: Partial<SleepBlock> = {}): SleepBlock {
  const startLocal = Date.parse(`${day}T00:00:00Z`) + (startH >= 12 ? startH - 24 : startH) * 3_600_000;
  const start = new Date(startLocal - IST * 60_000).toISOString();
  const end = new Date(startLocal - IST * 60_000 + hours * 3_600_000).toISOString();
  return block({ day, startAt: start, endAt: end, ...extra });
}

test('staged night: TIB, TST, latency, WASO, awakenings (≥ 60 s), efficiency, stages, clock times', () => {
  const t = (h: number, m = 0, sec = 0) => new Date(Date.UTC(2026, 11, 14, h, m, sec) - IST * 60_000).toISOString(); // local 14 Dec
  const segs: Segment[] = [
    { start: t(23, 15), end: t(23, 45), stage: 'awake' },
    { start: t(23, 45), end: t(25, 0), stage: 'light' },
    { start: t(25, 0), end: t(25, 0, 30), stage: 'awake' }, // 30 s: not an awakening
    { start: t(25, 0, 30), end: t(26, 30), stage: 'deep' },
    { start: t(26, 30), end: t(26, 40), stage: 'awake' }, // 10 min: an awakening
    { start: t(26, 40), end: t(30, 0), stage: 'rem' },
  ];
  const b = block({ day: '2026-12-15', startAt: t(23, 15), endAt: t(30, 30), inBedAt: t(23, 0), outOfBedAt: t(30, 30), segments: segs, manual: false, sourceId: 'watch' });
  const m = nightMetrics(b);
  close(m.timeInBedS!, 7.5 * 3600, 1e-9);
  close(m.sleepPeriod!.s, 6.25 * 3600, 1e-9);
  close(m.totalSleepS!, 6.25 * 3600 - 30 - 600, 1e-9);
  close(m.wasoS!, 630, 1e-9);
  assert.equal(m.awakenings, 1);
  close(m.latencyS!, 45 * 60, 1e-9);
  close(m.efficiency!, m.totalSleepS! / m.timeInBedS!, 1e-12);
  close(m.stages!.deep, 1.5 * 3600 - 30, 1e-9);
  close(m.stageShares!.rem, (3 * 3600 + 20 * 60) / m.totalSleepS!, 1e-12);
  close(m.startMin!, 23 * 60 + 45, 1e-9);
  close(m.endMin!, 6 * 60, 1e-9);
  close(m.midpointMin!, 2 * 60 + 52.5, 1e-9);
});

test('manual night: TST is "up to" the period without awake minutes; reported values used', () => {
  const n = night('2026-12-15', 23, 7);
  const m = nightMetrics(n);
  assert.equal(m.totalSleepUpTo, true);
  close(m.totalSleepS!, 7 * 3600, 1e-9);
  assert.equal(m.wasoS, null);
  assert.equal(m.timeInBedS, null);
  assert.equal(m.efficiency, null);
  assert.equal(m.stages, null);
  const withMore = nightMetrics({ ...n, reported: { trySleepAt: new Date(Date.parse(n.startAt) - 20 * 60_000).toISOString(), awakenings: 2, awakeS: 1800 } });
  assert.equal(withMore.totalSleepUpTo, false);
  close(withMore.totalSleepS!, 6.5 * 3600, 1e-9);
  assert.equal(withMore.awakenings, 2);
  close(withMore.latencyS!, 1200, 1e-9);
});

test('daily totals count naps; main is the longest unless marked; averages and debt over days with data', () => {
  const main = night('2026-12-15', 23, 7);
  const nap = block({ day: '2026-12-15', startAt: '2026-12-15T08:30:00Z', endAt: '2026-12-15T09:00:00Z', isMain: false });
  const [d] = dailyTotals([main, nap]);
  close(d!.totalSleepS, 7.5 * 3600, 1e-9);
  assert.equal(d!.naps, 1);
  assert.equal(chooseMain([nap, main]), main);
  assert.equal(chooseMain([{ ...nap, mainMarkedByUser: true, isMain: true }, main])!.id, nap.id);
  const totals = dailyTotals(Array.from({ length: 10 }, (_, i) => night(addDays('2026-12-01', i), 23, i < 5 ? 6 : 8)));
  close(averageSleep(totals, '2026-12-10', 7)!.meanS, ((2 * 6 + 5 * 8) / 7) * 3600, 1e-9);
  const debt = sleepDebt(totals, '2026-12-10', 8 * 3600);
  close(debt.debtS, 2 * 2 * 3600, 1e-9);
  assert.equal(debt.days, 7);
  assert.equal(proposedNeedS(16), 9 * 3600);
  assert.equal(proposedNeedS(30), 8 * 3600);
});

test('regularity is circular across midnight and leaves out travel nights', () => {
  // Alternating 23:30 and 00:30: an hour apart, not 23 hours.
  const nights = Array.from({ length: 14 }, (_, i) => night(addDays('2026-12-01', i), i % 2 ? 0.5 : 23.5, 7));
  const r = regularity(nights)!;
  assert.ok(r.startSdMin > 25 && r.startSdMin < 35, `start SD ${r.startSdMin}`);
  const travel = [...nights, { ...night('2026-12-15', 23.5, 7), endOffsetMin: 240, startOffsetMin: 240 }];
  assert.equal(withTravel(travel).at(-1)!.travel, true);
  assert.equal(regularity(travel)!.blocks, 14);
});

test('SRI is Phillips et al. 2017 (−100…100), reported limited to 0–100; null without a main sleep every day', () => {
  // Window: noon 30 Nov to noon 7 Dec (local), 144 h of pairs 24 h apart.
  const same = Array.from({ length: 7 }, (_, i) => night(addDays('2026-12-01', i), 23, 8));
  close(phillipsSri(same, 'manual', '2026-12-07')!, 100, 1e-9);
  close(sleepRegularityIndex(same, 'manual', '2026-12-07')!, 100, 1e-9);
  // Worked example: nights alternate 23:00–07:00 and 01:00–09:00. A full day against the next
  // disagrees 4 h (23–01 and 07–09 by the clock), agrees 20 h; the first half-day pair (30 Nov 12–24
  // asleep 23–24 vs 1 Dec 12–24 awake) agrees 11 h of 12, the last (6 Dec 0–12 asleep 1–9 vs 7 Dec
  // 0–12 asleep 0–7) 9 h of 12. 11 + 5 × 20 + 9 = 120 h of 144 match: SRI = −100 + 200 × 120/144.
  const shifted = Array.from({ length: 7 }, (_, i) => night(addDays('2026-12-01', i), i % 2 ? 1 : 23, 8));
  close(phillipsSri(shifted, 'manual', '2026-12-07')!, -100 + (200 * 120) / 144, 1e-9);
  close(sleepRegularityIndex(shifted, 'manual', '2026-12-07')!, (200 * 120) / 144 - 100, 1e-9);
  // Nights alternate with daytime sleep (23:00–07:00, then 11:00–19:00): a full day pair agrees 8 h
  // of 24; the half-day pairs 11 h (30 Nov 23–24 vs nothing) and 4 h (6 Dec 11–12 vs 7 Dec 0–7) of 12.
  // 11 + 5 × 8 + 4 = 55 h of 144: Phillips −100 + 200 × 55/144 ≈ −23.6, below chance, reported as 0.
  const flipped = Array.from({ length: 7 }, (_, i) => night(addDays('2026-12-01', i), i % 2 ? 11 : 23, 8));
  close(phillipsSri(flipped, 'manual', '2026-12-07')!, -100 + (200 * 55) / 144, 1e-9);
  assert.equal(sleepRegularityIndex(flipped, 'manual', '2026-12-07'), 0);
  assert.equal(sleepRegularityIndex(same.slice(1), 'manual', '2026-12-07'), null);
  assert.equal(sleepRegularityIndex(same, 'watch', '2026-12-07'), null);
});

test('social jet lag: free-day midpoint minus work-day midpoint', () => {
  // 2026-12-07 is a Monday. Work days Mon–Fri: midpoint 03:00; weekend 05:00.
  const nights = Array.from({ length: 14 }, (_, i) => {
    const day = addDays('2026-12-07', i);
    const wd = i % 7; // 0 = Monday
    return night(day, wd >= 5 ? 1 : 23, 8);
  });
  const j = socialJetLag(nights, [1, 2, 3, 4, 5], '2026-12-20')!;
  close(j.minutes, 120, 1e-9);
  assert.equal(j.workNights, 10);
  assert.equal(j.freeNights, 4);
});

test('baselines: 7-night mean vs 60 earlier nights (min 14), HRV on the log scale', () => {
  const nights = Array.from({ length: 30 }, (_, i) => ({ day: addDays('2026-11-01', i), value: i < 23 ? 60 + (i % 3) - 1 : 45 }));
  const b = baseline('hrv_rmssd', 'watch', nights)!;
  assert.equal(b.verdict, 'lower');
  assert.equal(b.lastNight, 45);
  assert.equal(b.nights, 29);
  assert.equal(baseline('min_hr_5m', 'watch', nights.slice(0, 14)), null);
  const steady = baseline('min_hr_5m', 'watch', Array.from({ length: 20 }, (_, i) => ({ day: addDays('2026-11-01', i), value: 50 + (i % 2) })))!;
  assert.equal(steady.verdict, 'within');
});

test('automatic tags follow their rules; user removals and additions win', () => {
  const start = '2026-12-14T17:30:00Z';
  const tags = automaticTags(
    start,
    [
      { at: '2026-12-14T10:00:00Z', caffeineMg: 80, alcoholG: null }, // 7.5 h before: late caffeine
      { at: '2026-12-14T16:00:00Z', caffeineMg: null, alcoholG: null }, // 1.5 h before: late meal
    ],
    ['2026-12-14T13:00:00Z'], // 4.5 h before: not late training
  );
  assert.deepEqual(tags, ['late_caffeine', 'late_meal']);
  assert.deepEqual(effectiveTags(tags, [{ tagId: 'late_meal', state: 'removed' }, { tagId: 'stress', state: 'added' }]), ['late_caffeine', 'stress']);
});

test('tag comparisons need 6 + 6 nights in 56 days and 4 weeks of data, and carry counts', () => {
  const nights = Array.from({ length: 40 }, (_, i) => ({ day: addDays('2026-11-01', i), tags: i % 3 === 0 ? ['late_training'] : [], values: { tst: i % 3 === 0 ? 6 * 3600 : 7 * 3600 } }));
  const c = compareTag(nights, 'late_training', 'tst', '2026-12-10')!;
  close(c.difference, -3600, 1e-9);
  assert.equal(c.tagged + c.untagged, 40);
  assert.equal(compareTag(nights.slice(0, 20), 'late_training', 'tst', '2026-11-20'), null);
});

test('manual prefill: median of the last 14 manual nights, across midnight', () => {
  const nights = [night('2026-12-01', 23.5, 7), night('2026-12-02', 0.5, 7), night('2026-12-03', 23.75, 7)];
  const p = manualPrefill(nights)!;
  close(p.startMin, 23 * 60 + 45, 1e-6);
  close(p.endMin, 6 * 60 + 45, 1e-6);
});
