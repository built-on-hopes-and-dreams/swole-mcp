// The sleep screens' commands and figures as the screens use them, through the phone's engine
// (lifestyle S-1…S-5): the manual sheet's time placement, a night and a nap logged and the day's
// total, the prefill from usual times, the check-in, tags taken off and put back as the sleep day
// does, one source per night when two sources report it, and the words the screens print.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { localIsoTime, manualPrefill, sleepBlockOf, type CommandOutput } from '@swole/shared';
import { lifestyleEngine, OWNER } from '../../../test/lifestyle-kit';
import { manualInstants, usualNight } from './entry';
import { comparisonText, durationText, recoveryText, shiftText } from './format';
import { atTime, clockText } from '../lifestyle/time';
import { nightsOf } from './types';

const NOW = new Date('2026-12-20T06:00:00.000Z');
const DAY = '2026-12-20';
type Engine = ReturnType<typeof lifestyleEngine>['engine'];
const listSleep = async (engine: Engine, day = DAY): Promise<CommandOutput<'list_sleep'>> => (await engine.query('list_sleep', { fromDay: day, toDay: day })).output as CommandOutput<'list_sleep'>;
const now = new Date('2026-12-20T06:00:00.000+05:30');

test('the manual sheet places a night by its waking: an evening time is the day before; getting up after waking', () => {
  // The phone's own offset now, as every lifestyle write carries it (2.3).
  const off = localIsoTime(now).slice(23);
  const x = manualInstants(DAY, { start: '23:40', end: '07:10', inBed: '23:15', outOfBed: '07:30', trySleep: '23:20' });
  assert.equal(x.startAt, `2026-12-19T23:40:00.000${off}`);
  assert.equal(x.endAt, `2026-12-20T07:10:00.000${off}`);
  assert.equal(x.inBedAt, `2026-12-19T23:15:00.000${off}`);
  assert.equal(x.trySleepAt, `2026-12-19T23:20:00.000${off}`);
  assert.equal(x.outOfBedAt, `2026-12-20T07:30:00.000${off}`);
  const nap = manualInstants(DAY, { start: '14:00', end: '14:40', inBed: '', outOfBed: '', trySleep: '' });
  assert.equal(nap.startAt.slice(0, 10), DAY, 'a nap the same day');
  assert.equal(nap.inBedAt, null);
});

test('typed times: a new one takes the zone’s offset at that day and time; a changed saved one keeps its own offset', (t) => {
  const tz = process.env.TZ;
  process.env.TZ = 'Europe/London';
  t.after(() => {
    process.env.TZ = tz;
  });
  // A night across the clocks going forward (29 Mar 2026, 01:00 GMT → 02:00 BST): each time its own offset.
  const spring = manualInstants('2026-03-29', { start: '23:30', end: '07:00', inBed: '', outOfBed: '', trySleep: '' });
  assert.equal(spring.startAt, '2026-03-28T23:30:00.000Z');
  assert.equal(spring.endAt, '2026-03-29T07:00:00.000+01:00');
  assert.equal(Date.parse(spring.endAt) - Date.parse(spring.startAt), 6.5 * 3_600_000, 'six and a half hours, not seven and a half');
  // A weigh-in saved in India, its time changed in London: it moves by the typed difference only.
  assert.equal(atTime('2026-12-15', '07:45', '2026-12-15T07:30:00.000+05:30'), '2026-12-15T07:45:00.000+05:30');
  // A night saved in India, changed in London.
  const kept = manualInstants('2026-12-20', { start: '23:40', end: '07:20', inBed: '', outOfBed: '', trySleep: '' }, { startAt: '2026-12-19T23:40:00.000+05:30', endAt: '2026-12-20T07:10:00.000+05:30' });
  assert.equal(kept.startAt, '2026-12-19T23:40:00.000+05:30');
  assert.equal(kept.endAt, '2026-12-20T07:20:00.000+05:30');
});

test('a manual night: its figures, absent ones absent, the day total; deleting it with Undo', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW });
  const night = await engine.run('log_sleep', { startAt: '2026-12-19T23:40:00.000+05:30', endAt: '2026-12-20T07:10:00.000+05:30', main: true, awakeS: 1200, inBedAt: '2026-12-19T23:15:00.000+05:30', outOfBedAt: '2026-12-20T07:30:00.000+05:30' });
  const s = await listSleep(engine);
  const nights = nightsOf(s);
  const main = nights.find((n) => n.isMain)!;
  assert.equal(nights.length, 1);
  assert.equal(main.metrics.totalSleepS, 7.5 * 3600 - 1200);
  assert.equal(main.metrics.stages, null, 'a manual night has no stages');
  assert.ok(main.metrics.efficiency! > 0.8);
  assert.equal(s.days[0]!.totalSleepS, main.metrics.totalSleepS);
  const nightId = (night.output as { sleep: { id: string } }).sleep.id;
  const del = await engine.run('delete_sleep', { sleepId: nightId });
  assert.equal(nightsOf(await listSleep(engine)).length, 0);
  await engine.undo(del.changeId!);
  assert.equal(nightsOf(await listSleep(engine)).length, 1);
});

test('naps count toward the day; the longest is main unless marked', async () => {
  const { engine } = lifestyleEngine({ now: () => new Date('2026-12-20T18:00:00.000Z') });
  await engine.run('log_sleep', { startAt: '2026-12-19T23:40:00.000+05:30', endAt: '2026-12-20T06:10:00.000+05:30' });
  await engine.run('log_sleep', { startAt: '2026-12-20T14:00:00.000+05:30', endAt: '2026-12-20T14:30:00.000+05:30', main: false });
  const s = await listSleep(engine);
  assert.equal(s.days[0]!.naps, 1);
  assert.equal(s.days[0]!.totalSleepS, 6.5 * 3600 + 1800);
  assert.equal(nightsOf(s).find((n) => n.isMain)!.startAt, '2026-12-19T23:40:00.000+05:30');
});

test('the manual sheet prefills the median start and end of recent manual nights', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW });
  const starts = ['23:10', '23:40', '00:20'];
  for (const [i, st] of starts.entries()) {
    const wake = `2026-12-1${5 + i}`;
    const startDay = st < '12:00' ? wake : `2026-12-1${4 + i}`;
    await engine.run('log_sleep', { startAt: `${startDay}T${st}:00.000+05:30`, endAt: `${wake}T07:0${i}:00.000+05:30` });
  }
  const manual = new Set(engine.read('data_sources', { kind: 'manual' }).map((r) => String(r.id)));
  const p = manualPrefill(engine.aggregates('sleep_session', {}, [['end_at', 'desc']]).map((s) => sleepBlockOf(s.value, manual)));
  assert.deepEqual(p, { startMin: 23 * 60 + 40, endMin: 7 * 60 + 1 }, 'median across midnight');
});

test('the check-in: one a day, a second replaces it; deleted with Undo', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW });
  await engine.run('log_sleep_checkin', { at: '2026-12-20T07:30:00.000+05:30', rested: 2, quality: 3, tags: ['stress'], note: '' });
  await engine.run('log_sleep_checkin', { at: '2026-12-20T07:45:00.000+05:30', rested: 4, quality: 4, tags: [], note: '' });
  const c = engine.aggregate('sleep_checkin', { day: DAY })!.value;
  assert.deepEqual([c.rested, c.quality, c.tags], [4, 4, []]);
  const del = await engine.run('delete_sleep_checkin', { day: DAY });
  assert.equal(engine.aggregate('sleep_checkin', { day: DAY }), null);
  await engine.undo(del.changeId!);
  assert.equal(engine.aggregate('sleep_checkin', { day: DAY })!.value.rested, 4);
});

test('tags as the sleep day changes them: an automatic tag taken off stays off, and comes back when added', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW });
  await engine.run('log_food', { at: '2026-12-19T22:30:00.000+05:30', items: [{ quick: { label: 'Late dinner', values: { energy_j: 2_000_000 } } }] });
  const r = await engine.run('log_sleep', { startAt: '2026-12-19T23:40:00.000+05:30', endAt: '2026-12-20T07:10:00.000+05:30' });
  const id = (r.output as { sleep: { id: string } }).sleep.id;
  const tagsOf = async () => nightsOf(await listSleep(engine))[0]!.tags;
  assert.ok((await tagsOf()).includes('late_meal'), 'food within 2 h of sleep');
  await engine.run('update_sleep', { sleepId: id, tags: ['stress'], removeTags: ['late_meal'] });
  assert.deepEqual((await tagsOf()).sort(), ['stress']);
  await engine.run('update_sleep', { sleepId: id, tags: ['stress', 'late_meal'] });
  assert.deepEqual((await tagsOf()).sort(), ['late_meal', 'stress']);
});

test('two sources for one night: the preferred one counts, the other is returned not shown; choosing the other switches them', async () => {
  const { engine } = lifestyleEngine({ now: () => NOW });
  await engine.run('log_sleep', { startAt: '2026-12-19T23:40:00.000+05:30', endAt: '2026-12-20T07:10:00.000+05:30' });
  // A watch's night arrives (the Health Connect importer is stage P2-D): written to the mirror as the pull would.
  const watch = randomUUID();
  const sid = randomUUID();
  engine.sql.runSync(`INSERT INTO data_sources (owner_id, id, kind, package_name, label, seq, version) VALUES (?, ?, 'health_connect', 'com.watch', 'Watch', 2, 1)`, OWNER, watch);
  engine.sql.runSync(
    `INSERT INTO sleep_sessions (owner_id, id, start_at, start_offset_min, end_at, end_offset_min, is_main, main_marked_by_user, source_id, seq, version) VALUES (?, ?, '2026-12-19T18:05:00.000Z', 330, '2026-12-20T01:35:00.000Z', 330, 1, 0, ?, 3, 1)`,
    OWNER,
    sid,
    watch,
  );
  engine.sql.runSync(`INSERT INTO sleep_segments (owner_id, session_id, start_at, end_at, stage_id, seq) VALUES (?, ?, '2026-12-19T18:05:00.000Z', '2026-12-20T01:35:00.000Z', 'asleep', 3)`, OWNER, sid);
  let s = await listSleep(engine);
  let nights = nightsOf(s);
  assert.equal(nights.length, 2);
  assert.equal(nights.filter((n) => n.shown).length, 1, 'one truth per night');
  assert.equal(nights.find((n) => n.shown)!.sourceId, watch, 'a linked source before the manual one');
  assert.equal(s.days[0]!.totalSleepS, 7.5 * 3600, 'not counted twice');
  const manual = nights.find((n) => !n.shown)!.sourceId;
  await engine.run('update_lifestyle_settings', { sourcePreferences: [{ dataKind: 'sleep', sourceId: manual }] });
  s = await listSleep(engine);
  nights = nightsOf(s);
  assert.equal(nights.find((n) => n.shown)!.sourceId, manual);
});

test('the words the sleep screens print', () => {
  assert.equal(durationText(7 * 3600 + 25 * 60), '7 h 25 min');
  assert.equal(durationText(45 * 60), '45 min');
  assert.equal(durationText(7 * 3600 + 59 * 60 + 45), '8 h 00 min', 'minutes rounded before the hours split (never "7 h 60 min")');
  assert.equal(clockText(6 * 60 + 59.6), '07:00', 'never "06:60"');
  assert.equal(shiftText(70), '1 h 10 min later');
  assert.equal(shiftText(-25), '25 min earlier');
  assert.equal(
    comparisonText({ tag: 'late_training', metric: 'totalSleepS', difference: -34 * 60, tagged: 9, untagged: 21 }),
    'Late training: on average, on those nights, 34 min less total sleep (9 nights vs 21)',
  );
  assert.equal(
    recoveryText({ signal: 'hrv_rmssd', sourceId: 's', lastNight: 50, weekMean: 52, baselineMean: 61, baselineSd: 0.1, nights: 30, verdict: 'lower' }),
    'HRV this week lower than your normal (52 ms vs 61 ms)',
  );
});

test('a new night never opens with a time still to come, nor longer than it can have been', () => {
  const at = (h: number, m: number) => new Date(2026, 11, 28, h, m);
  const late = { startMin: 1370, endMin: 380 };
  assert.deepEqual(usualNight('2026-12-28', late, at(8, 0)), { start: '22:50', end: '06:20' });
  assert.deepEqual(usualNight('2026-12-28', late, at(3, 31)), { start: '22:50', end: '03:31' });
  assert.deepEqual(usualNight('2026-12-27', late, at(3, 31)), { start: '22:50', end: '06:20' }, 'an earlier day is over');
  const after = { startMin: 30, endMin: 450 };
  assert.deepEqual(usualNight('2026-12-28', after, at(3, 31)), { start: '00:30', end: '03:31' });
  for (const [h, m] of [[0, 10], [0, 30]] as const) assert.deepEqual(usualNight('2026-12-28', after, at(h, m)), { start: '00:30', end: '' }, 'not asleep yet by the usual time');
});
