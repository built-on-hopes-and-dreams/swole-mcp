// The body screens' commands as the screens run them, through the phone's engine (lifestyle B-1…B-3,
// B-7): a weigh-in and its fix and Undo, body fat with its method and the saved Navy estimate, a
// round of measurements from the tracked sites (both sides), cycle markers on and off with Undo,
// and the figures the screens print (rate with its range, hide numbers, measurements due).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveUnits, type CommandOutput } from '@swole/shared';
import { lifestyleEngine } from '../../../test/lifestyle-kit';
import { changeText, rateText, siteLabel, weightText } from './format';
import { measurementDue, roundSeries, tracksBothSides } from './rounds';

const NOW = new Date('2026-12-20T03:00:00.000Z');
const DAY = '2026-12-20';
const at = (day: string, hhmm = '07:00') => `${day}T${hhmm}:00.000+05:30`;
const dayBefore = (n: number) => new Date(Date.parse(`${DAY}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
const units = resolveUnits({ system: 'metric', custom: {} });
type Engine = ReturnType<typeof lifestyleEngine>['engine'];
const listBody = async (engine: Engine): Promise<CommandOutput<'list_body'>> => (await engine.query('list_body', { fromDay: dayBefore(27), toDay: DAY })).output as CommandOutput<'list_body'>;

test('weigh-ins: logged, fixed and undone through the engine; list_body gives the trend and a rate with its range', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW });
  for (let i = 13; i >= 0; i--) await engine.run('log_weight', { massKg: 80 - (13 - i) * 0.07, at: at(dayBefore(i)), method: 'manual', note: '' });
  const body = await listBody(engine);
  assert.equal(body.weighIns.length, 14);
  assert.equal(body.trend.length, 14);
  assert.ok(body.rate && body.rate.kgPerWeek < 0, 'losing');
  const r = rateText(units, body.rate!, false);
  assert.match(r.value, /^−0\.\d kg$/);
  assert.equal(r.range, null, 'weigh-ins on one line leave no range to tell');
  assert.equal(rateText(units, { kgPerWeek: -0.2, lowKgPerWeek: -0.4, highKgPerWeek: -0.01, days: 7, windowDays: 14 }, false).range, 'Likely between −0.4 kg and 0 kg a week', 'never a minus nought');
  assert.deepEqual(rateText(units, body.rate!, true), { value: 'losing', range: null }, 'hide numbers keeps the direction only');
  assert.equal(weightText(units, 80, true), '•••');
  assert.equal(weightText(units, 72.35, false, true), '72.35 kg', 'a weigh-in reads as typed');
  assert.equal(weightText(units, 72.35, false), '72.4 kg', 'a trend keeps one decimal');
  assert.equal(changeText(units, -1.2, true), 'down');

  const last = body.weighIns[body.weighIns.length - 1]!;
  await engine.run('update_measurement', { readingId: last.id, version: last.version, value: 79.5, note: 'new scale' });
  const fixed = engine.aggregate('body_measurement', { id: last.id })!.value;
  assert.equal(fixed.value, 79.5);
  assert.equal(fixed.note, 'new scale');
  const del = await engine.run('delete_measurement', { readingId: last.id });
  assert.equal(engine.aggregate('body_measurement', { id: last.id }), null);
  await engine.undo(del.changeId!);
  assert.equal(engine.aggregate('body_measurement', { id: last.id })!.value.value, 79.5, 'Undo writes it back');
});

test('body fat keeps its method; the Navy estimate needs the tape and saves only when asked', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW, sex: 'male', statureM: 1.78 });
  await engine.run('log_weight', { massKg: 80, at: at(DAY, '07:00'), method: 'manual', note: '' });
  await engine.run('log_body_fat', { fraction: 0.2, method: 'bia', at: at(DAY, '07:05'), note: '' });
  let body = await listBody(engine);
  assert.deepEqual(body.bodyFat.map((b) => [b.method, b.fraction]), [['bia', 0.2]]);
  assert.equal(body.navyEstimate, null, 'no tape yet');
  await engine.run('log_measurements', { readings: [{ kind: 'neck', value: 0.39 }, { kind: 'waist_navel', value: 0.86 }], at: at(DAY, '07:10'), note: '' });
  body = await listBody(engine);
  assert.ok(body.navyEstimate && body.navyEstimate.fraction > 0.1 && body.navyEstimate.fraction < 0.3);
  assert.equal(body.bodyFat.length, 1, 'shown, not saved');
  await engine.run('log_body_fat', { fraction: body.navyEstimate!.fraction, method: 'navy', at: at(DAY, '07:20'), note: '' });
  body = await listBody(engine);
  assert.deepEqual(body.bodyFat.map((b) => b.method), ['bia', 'navy']);
});

test('a round of measurements from the tracked sites: both sides adds the other side; previous values come back', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW });
  const tracked = [
    { kind: 'waist_navel', side: 'none', pose: 'none' },
    { kind: 'upper_arm', side: 'left', pose: 'flexed' },
    { kind: 'thigh', side: 'right', pose: 'none' },
  ] as const;
  await engine.run('update_lifestyle_settings', { trackedMeasurements: [...tracked] });
  assert.equal(tracksBothSides([...tracked]), false);
  const rows = roundSeries([...tracked], true);
  assert.deepEqual(rows.map(siteLabel), ['Weight', 'Height', 'Waist at navel', 'Upper arm, left, flexed', 'Upper arm, right, flexed', 'Thigh, right', 'Thigh, left']);
  assert.equal(roundSeries([...tracked], false).length, 5);
  await engine.run('log_measurements', { readings: rows.map((r, i) => ({ ...r, value: r.kind === 'weight' ? 80 : r.kind === 'height' ? 1.8 : 0.3 + i * 0.01 })), at: at(DAY), note: '' });
  const saved = engine.aggregates('body_measurement', { day: DAY }, [['at', 'asc']]);
  assert.equal(saved.length, 7);
  assert.equal(new Set(saved.map((s) => s.value.at)).size, 1, 'one round, one time');
  const body = await listBody(engine);
  assert.equal(body.measurements.length, 6, 'the weight is among the weigh-ins');
});

test('measurements due follows the cadence from the last round', () => {
  assert.equal(measurementDue(null, '2026-12-01', DAY), null);
  assert.equal(measurementDue(14, null, DAY), 'No measurements yet: your first round is due.');
  assert.equal(measurementDue(14, '2026-12-10', DAY), 'Next measurements in 4 days');
  assert.equal(measurementDue(14, '2026-12-07', DAY), 'Next measurements tomorrow');
  assert.equal(measurementDue(7, '2026-12-01', DAY), 'Measurements are due');
});

test('cycle markers: a period day marked, its flow changed in place, taken off with Undo; one per day', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW });
  await engine.run('update_lifestyle_settings', { cycleMarkersEnabled: true });
  await engine.run('log_cycle_marker', { day: DAY, flow: 'light' });
  await engine.run('log_cycle_marker', { day: DAY, flow: 'heavy' });
  const marks = engine.read('cycle_markers');
  assert.deepEqual(marks.map((m) => m.flow_id), ['heavy']);
  const off = await engine.run('delete_cycle_marker', { markerId: String(marks[0]!.id) });
  assert.equal(engine.read('cycle_markers').length, 0);
  await engine.undo(off.changeId!);
  assert.deepEqual(engine.read('cycle_markers').map((m) => m.flow_id), ['heavy']);
});
