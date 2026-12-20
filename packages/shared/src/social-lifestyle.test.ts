// Friends' lifestyle summaries come from the owner's rows through the same functions as their own
// screens (lifestyle 2.12): one rule per figure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { friendBodySummary, friendDietSummary, friendSleepSummary } from './social-lifestyle.ts';
import { dailyTotals, regularity, sleepBlockOf } from './sleep/metrics.ts';
import type { FoodEntry, FoodRevision, SleepSession } from './db/lifestyle-aggregates.ts';
import type { WeighIn } from './db/aggregates.ts';

const MANUAL = '11111111-1111-4111-8111-111111111111';
const night = (day: string, startH: number, hours: number, o: Partial<SleepSession> = {}): SleepSession => {
  // Local India times; the night ends on `day`.
  const end = Date.parse(`${day}T00:00:00Z`) + ((startH >= 12 ? startH - 24 : startH) + hours) * 3_600_000 - 330 * 60_000;
  const iso = (ms: number) => new Date(ms).toISOString().replace('Z', '').slice(0, 19);
  const at = (ms: number) => `${iso(ms + 330 * 60_000)}+05:30`;
  const start = end - hours * 3_600_000;
  return {
    id: `${day}-${startH}`,
    startAt: at(start),
    endAt: at(end),
    isMain: true,
    mainMarkedByUser: false,
    inBedAt: null,
    outOfBedAt: null,
    reported: { trySleepAt: null, awakenings: null, awakeS: null },
    segments: [{ start: new Date(start).toISOString(), end: new Date(end).toISOString(), stage: 'asleep' }],
    vitals: [],
    tags: [],
    sourceId: MANUAL,
    externalId: null,
    ...o,
  };
};

test("friends' sleep: the owner's daily totals and circular regularity, not plain SD", () => {
  // Bedtimes either side of midnight: a plain SD of clock minutes would read hours; the circular SD reads 30 minutes.
  const nights = Array.from({ length: 14 }, (_, i) => night(`2026-12-${String(i + 1).padStart(2, '0')}`, i % 2 ? 0.5 : 23.5, 7));
  const s = friendSleepSummary(nights, new Set([MANUAL]), '2026-12-14', 28);
  const blocks = nights.map((n) => sleepBlockOf(n, new Set([MANUAL])));
  assert.equal(s.nights, 14);
  assert.equal(s.avgTotalSleepS, 7 * 3600);
  assert.equal(s.upTo, true, 'hand-entered nights without awake time are "up to"');
  assert.equal(s.midpointSdMin, regularity(blocks)!.midpointSdMin);
  assert.ok(s.midpointSdMin! > 25 && s.midpointSdMin! < 35, String(s.midpointSdMin));
  // Reported awake time counts for manual nights, as on the owner's screen.
  const awake = friendSleepSummary([night('2026-12-14', 23, 8, { reported: { trySleepAt: null, awakenings: 1, awakeS: 1800 } })], new Set([MANUAL]), '2026-12-14', 28);
  assert.equal(awake.avgTotalSleepS, dailyTotals([sleepBlockOf(night('2026-12-14', 23, 8, { reported: { trySleepAt: null, awakenings: 1, awakeS: 1800 } }), new Set([MANUAL]))])[0]!.totalSleepS);
  assert.equal(awake.avgTotalSleepS, 8 * 3600 - 1800);
  assert.equal(awake.upTo, false);
});

test("friends' diet: days logged and protein per day, 'at least' when an entry states none", () => {
  const rev: FoodRevision = { revision: 1, name: 'Dal', brand: null, basisAmount: 100, basisUnit: 'g', yieldG: null, servings: null, values: { energy_j: 500_000, protein_g: 7 }, ingredients: [], createdAt: '2026-01-01T00:00:00Z', sourceNote: null };
  const entry = (id: string, at: string, o: Partial<FoodEntry> = {}): FoodEntry => ({ id, at, mealSlotId: 's', food: { id: 'f-dal', revision: 1 }, quantity: 200, portion: null, quickLabel: null, quick: null, origin: 'search', stackId: null, savedMealId: null, note: '', ...o });
  const s = friendDietSummary(
    [entry('a', '2026-12-13T13:00:00+05:30'), entry('b', '2026-12-14T01:00:00+05:30'), entry('c', '2026-12-14T13:00:00+05:30', { food: null, quickLabel: 'Chai', quick: { energy_j: 300_000 }, quantity: 1, origin: 'quick' }), entry('old', '2026-11-01T13:00:00+05:30')],
    new Map([['f-dal#1', rev]]),
    '2026-12-14',
    28,
  );
  assert.deepEqual(s, { days: 28, daysLogged: 2, proteinAvgG: 14, proteinAtLeast: true });
});

test("friends' body: direction from the rate's interval, the rate hidden when the owner hides numbers", () => {
  const w = (i: number, kg: number): WeighIn => ({ id: String(i), at: new Date(Date.parse('2026-12-01T07:00:00+05:30') + i * 86_400_000).toISOString(), massKg: kg, method: 'scale', sourceId: MANUAL, externalId: null, note: '' });
  const losing = Array.from({ length: 14 }, (_, i) => w(i, 80 - i * 0.1));
  const rank = { preferred: null, linked: [MANUAL] };
  const shown = friendBodySummary(losing, { rank, endDay: '2026-12-14', windowDays: 14, hideNumbers: false });
  assert.equal(shown.direction, 'down');
  assert.ok(Math.abs(shown.rateKgPerWeek! + 0.7) < 1e-9);
  const hidden = friendBodySummary(losing, { rank, endDay: '2026-12-14', windowDays: 14, hideNumbers: true });
  assert.deepEqual([hidden.direction, hidden.rateKgPerWeek], ['down', null]);
  const noisy = Array.from({ length: 14 }, (_, i) => w(i, 80 + (i % 2 ? 0.8 : -0.8)));
  assert.equal(friendBodySummary(noisy, { rank, endDay: '2026-12-14', windowDays: 14, hideNumbers: false }).direction, 'steady');
  assert.equal(friendBodySummary(losing.slice(0, 2), { rank, endDay: '2026-12-14', windowDays: 14, hideNumbers: false }).direction, null, 'too few weigh-ins');
});
