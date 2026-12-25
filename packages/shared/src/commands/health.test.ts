// Health store imports and consents on the in-memory store: one write path (the rows a manual entry
// makes, under the writing app as a source), re-imports are the same row, deletions follow the source,
// the same input rules as manual entries, preferred source for steps, consents per notice version.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { MemDb, runMem } from '../db/mem-tx.ts';
import type { TxActor } from '../db/tx.ts';
import { DEFAULT_PRIVACY } from '../social.ts';
import { derivedUuid } from '../db/ids.ts';
import { CONSENT_NOTICES } from '../consents.ts';
import { importProblem, type ImportRecord } from '../health.ts';
import { AGENT_COMMANDS, AGENT_SCOPES, CommandError, commandByName } from './index.ts';

const OWNER = '7d8f1a52-3c3e-4b8a-9a40-2f8f0c1d2e3f';
const MANUAL = '11111111-1111-4111-8111-111111111111';
const APP: TxActor = { kind: 'app', id: '00000000-0000-4000-8000-0000000000c1', name: 'Swole app', scopes: AGENT_SCOPES };
const AGENT: TxActor = { kind: 'agent', id: 'claude', name: 'Claude', scopes: AGENT_SCOPES };
const FIT = 'com.google.android.apps.fitness';
const SCALE = 'com.example.scale';

function store(now = '2026-12-15T08:00:00.000Z') {
  const db = new MemDb();
  db.seed('profile', { username: 'me', displayName: 'Me', avatarPath: null, providerAvatarUrl: null, birthDate: '1995-05-01', sex: 'male', units: { system: 'metric', custom: {} }, setCounts: {}, onboardedAt: now, createdAt: now }, OWNER);
  db.seed('privacy', { ...DEFAULT_PRIVACY, bio: '' }, OWNER);
  db.seed(
    'lifestyle_settings',
    { dietType: null, calcBasis: null, activityFactor: null, stepTarget: null, sleepNeedS: null, measurementCadenceDays: null, hideNumbers: false, glassM3: null, bottleM3: null, proteinPerMealG: null, rateWindowDays: 14, cycleMarkersEnabled: false, workoutMakesTrainingDay: false, referenceSet: 'icmr_nin_2020', workDays: [1, 2, 3, 4, 5], trackedMeasurements: [], sourcePreferences: [], reminders: [] },
    OWNER,
  );
  db.table('data_sources').set(JSON.stringify([OWNER, MANUAL]), { owner_id: OWNER, id: MANUAL, kind: 'manual', package_name: null, label: 'Entered by hand', seq: 0, version: 0 });
  // The user agreed to the health-data notice (DPDP): lifestyle writes need it.
  db.table('consents').set(JSON.stringify([OWNER, 'c0']), { owner_id: OWNER, id: 'c0', purpose: 'health_data', notice_version: '2026-12-21', granted_at: '2026-01-01T00:00:00.000Z', withdrawn_at: null, seq: 0, version: 0 });
  // And to linking the health store.
  db.table('consents').set(JSON.stringify([OWNER, 'c1']), { owner_id: OWNER, id: 'c1', purpose: 'health_connect', notice_version: '2026-12-21', granted_at: '2026-01-01T00:00:00.000Z', withdrawn_at: null, seq: 0, version: 0 });
  let clock = Date.parse(now);
  const run = async (name: string, input: Record<string, unknown>, actor: TxActor = APP) => {
    const cmd = commandByName(name)!;
    clock += 1000;
    const r = await runMem(db, cmd, input, { owner: OWNER, actor, now: new Date(clock).toISOString(), changeId: randomUUID() });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return r.output as any;
  };
  const imp = (records: ImportRecord[], deletions: Record<string, unknown>[] = [], platform = 'health_connect') => run('import_health_records', { platform, origins: [], records, deletions });
  return { db, run, imp };
}

const weight = (ext: string, massKg: number, at = '2026-12-15T07:30:00+05:30', origin = SCALE): ImportRecord => ({ kind: 'weight', externalId: ext, origin, at, massKg, method: 'scale' });

test('import_health_records is the app’s alone: never an MCP tool', () => {
  assert.deepEqual(commandByName('import_health_records')!.actors, ['app']);
  assert.ok(!AGENT_COMMANDS.some((c) => c.name === 'import_health_records' || c.name === 'give_consent' || c.name === 'withdraw_consent'));
});

test('weigh-ins: the row a manual weigh-in makes, under the writing app; a re-import is the same row; a change updates it; a deletion removes it', async () => {
  const s = store();
  const first = await s.imp([weight('w1', 80.2)]);
  assert.equal(first.inserted, 1);
  const [w] = s.db.all('body_measurements');
  const source = derivedUuid(OWNER, 'health_connect', SCALE);
  assert.equal(w!.source_id, source);
  assert.equal(w!.external_id, 'w1');
  assert.equal(w!.id, derivedUuid('import', source, 'weight', 'w1'), 'the same id on every phone and the server');
  assert.equal(w!.utc_offset_min, 330, 'the offset where it happened');
  assert.equal(s.db.all('data_sources').find((d) => d.id === source)!.kind, 'health_connect');
  assert.equal((await s.imp([weight('w1', 80.2)])).unchanged, 1);
  assert.equal(s.db.all('body_measurements').length, 1);
  assert.equal((await s.imp([weight('w1', 80.4)])).updated, 1);
  assert.equal(s.db.all('body_measurements')[0]!.value, 80.4);
  // A manual note the user added stays when the source rewrites the record.
  await s.run('update_measurement', { readingId: w!.id, note: 'after travel' });
  await s.imp([weight('w1', 80.5)]);
  assert.equal(s.db.all('body_measurements')[0]!.note, 'after travel');
  assert.equal((await s.imp([], [{ kind: 'weight', externalId: 'w1' }])).deleted, 1);
  assert.equal(s.db.all('body_measurements').length, 0);
  // A deletion of a record never imported is nothing.
  assert.equal((await s.imp([], [{ kind: 'weight', externalId: 'nope' }])).deleted, 0);
});

test('a deletion reaches only the platform’s own rows: a manual weigh-in with the same id text stays', async () => {
  const s = store();
  await s.imp([weight('w1', 80)], [], 'healthkit');
  await s.imp([], [{ kind: 'weight', externalId: 'w1' }], 'health_connect');
  assert.equal(s.db.all('body_measurements').length, 1);
});

test('body fat and composition land in their own tables with the reading’s method and kind', async () => {
  const s = store();
  await s.imp([
    { kind: 'body_fat', externalId: 'b1', origin: SCALE, at: '2026-12-15T07:30:00+05:30', fraction: 0.18, method: 'scale' },
    { kind: 'composition', externalId: 'c1', origin: SCALE, at: '2026-12-15T07:30:00+05:30', composition: 'lean_mass', value: 62.5 },
    { kind: 'composition', externalId: 'c2', origin: SCALE, at: '2026-12-15T07:30:00+05:30', composition: 'bmr', value: 85 },
  ]);
  assert.equal(s.db.all('body_fat_readings')[0]!.method_id, 'scale');
  assert.deepEqual(s.db.all('body_composition_readings').map((r) => [r.kind_id, r.value]).sort(), [['bmr', 85], ['lean_mass', 62.5]]);
  assert.equal((await s.imp([{ kind: 'composition', externalId: 'c1', origin: SCALE, at: '2026-12-15T07:30:00+05:30', composition: 'lean_mass', value: 62.7 }])).updated, 1);
  const body = await s.run('list_body', { fromDay: '2026-12-01', toDay: '2026-12-15' });
  assert.equal(body.bodyFat.length, 1);
});

const night = (ext: string, start: string, end: string, o: Partial<Extract<ImportRecord, { kind: 'sleep' }>> = {}): ImportRecord => ({
  kind: 'sleep',
  externalId: ext,
  origin: FIT,
  startAt: start,
  endAt: end,
  segments: [],
  vitals: [],
  ...o,
});

test('sleep: a staged night with vitals; the user’s tags stay through a re-import; a deleted main night hands main to the nap', async () => {
  const s = store('2026-12-15T12:00:00.000Z');
  const staged = night('n1', '2026-12-14T23:00:00+05:30', '2026-12-15T07:00:00+05:30', {
    segments: [
      { start: '2026-12-14T23:00:00+05:30', end: '2026-12-14T23:20:00+05:30', stage: 'awake' },
      { start: '2026-12-14T23:20:00+05:30', end: '2026-12-15T02:00:00+05:30', stage: 'light' },
      { start: '2026-12-15T02:00:00+05:30', end: '2026-12-15T03:30:00+05:30', stage: 'deep' },
      { start: '2026-12-15T03:30:00+05:30', end: '2026-12-15T07:00:00+05:30', stage: 'rem' },
    ],
    vitals: [
      { vitalId: 'min_hr_5m', value: 48 },
      { vitalId: 'hrv_rmssd', value: 62 },
    ],
  });
  await s.imp([staged, night('nap', '2026-12-15T13:00:00+05:30', '2026-12-15T13:40:00+05:30')]);
  const sessions = s.db.all('sleep_sessions');
  assert.equal(sessions.length, 2);
  const main = sessions.find((x) => x.external_id === 'n1')!;
  assert.equal(main.is_main, true);
  assert.equal(s.db.all('sleep_segments').filter((g) => g.session_id === main.id).length, 4);
  assert.deepEqual(s.db.all('sleep_session_vitals').map((v) => [v.vital_id, v.method]).sort(), [['hrv_rmssd', 'computed_from_samples'], ['min_hr_5m', 'computed_from_samples']]);
  const list = await s.run('list_sleep', { fromDay: '2026-12-15', toDay: '2026-12-15' });
  const n = list.nights.find((x: { id: string }) => x.id === main.id);
  assert.equal(n.metrics.timeInBedS, 8 * 3600, 'a wearable’s session is its time in bed');
  assert.equal(n.metrics.latencyS, 20 * 60, 'from in bed to the first sleep stage');
  await s.run('update_sleep', { sleepId: main.id, tags: ['stress'] });
  assert.equal((await s.imp([staged])).unchanged, 1);
  await s.imp([{ ...staged, vitals: [{ vitalId: 'min_hr_5m', value: 47 }] } as ImportRecord]);
  assert.deepEqual(s.db.all('sleep_session_tags').map((t) => t.tag_id), ['stress']);
  await s.imp([], [{ kind: 'sleep', externalId: 'n1' }]);
  assert.equal(s.db.all('sleep_sessions').length, 1);
  assert.equal(s.db.all('sleep_sessions')[0]!.is_main, true, 'the nap is the day’s main sleep now');
});

test('an unstaged night is one asleep segment, so its total sleep is its length', async () => {
  const s = store();
  await s.imp([night('u1', '2026-12-14T23:00:00+05:30', '2026-12-15T06:30:00+05:30')]);
  assert.deepEqual(s.db.all('sleep_segments').map((g) => g.stage_id), ['asleep']);
});

test('steps: one count per day and source, updated in place; the day shows the preferred source’s count, never a sum', async () => {
  const s = store();
  await s.imp([
    { kind: 'steps', origin: FIT, day: '2026-12-15', steps: 8000 },
    { kind: 'steps', origin: 'com.sec.android.app.shealth', day: '2026-12-15', steps: 9500 },
  ]);
  assert.equal((await s.run('get_day', { day: '2026-12-15' })).steps, 8000, 'first linked is preferred');
  assert.equal((await s.imp([{ kind: 'steps', origin: FIT, day: '2026-12-15', steps: 8100 }])).updated, 1);
  assert.equal(s.db.all('step_counts').length, 2);
  await s.run('update_lifestyle_settings', { sourcePreferences: [{ dataKind: 'steps', sourceId: derivedUuid(OWNER, 'health_connect', 'com.sec.android.app.shealth') }] });
  assert.equal((await s.run('get_day', { day: '2026-12-15' })).steps, 9500);
  // Beside the expenditure estimate (X-12): the preferred count per day and their mean over the estimate's window.
  await s.imp([{ kind: 'steps', origin: 'com.sec.android.app.shealth', day: '2026-12-14', steps: 6500 }]);
  const sum = await s.run('get_nutrition_summary', { fromDay: '2026-12-14', toDay: '2026-12-15' });
  assert.deepEqual(sum.days.map((d: { steps: number | null }) => d.steps), [6500, 9500]);
  assert.deepEqual(sum.steps, { mean: 8000, days: 2, windowDays: 28 });
});

test('steps: a recount removes only the counts the recounting phone wrote and no longer finds; another phone’s stay', async () => {
  const s = store();
  const SH = 'com.sec.android.app.shealth';
  const WATCH = 'com.example.watch';
  await s.imp([
    { kind: 'steps', origin: FIT, day: '2026-12-15', steps: 8000 },
    { kind: 'steps', origin: SH, day: '2026-12-15', steps: 9500 },
    { kind: 'steps', origin: SH, day: '2026-12-14', steps: 6500 },
  ]);
  // A second phone on the same platform imported a watch's count of the 15th.
  await s.imp([{ kind: 'steps', origin: WATCH, day: '2026-12-15', steps: 7000 }]);
  await s.imp([{ kind: 'steps', origin: FIT, day: '2026-12-15', steps: 8000 }], [], 'healthkit');
  // Samsung Health's steps of the 15th were deleted at the source on the first phone: its recount names that count.
  const r = await s.imp([], [{ kind: 'steps', day: '2026-12-15', gone: [{ origin: SH, steps: 9500 }] }]);
  assert.equal(r.deleted, 1);
  const name = (id: unknown) =>
    id === derivedUuid(OWNER, 'health_connect', FIT) ? 'fit' : id === derivedUuid(OWNER, 'health_connect', SH) ? 'shealth' : id === derivedUuid(OWNER, 'health_connect', WATCH) ? 'watch' : 'other';
  const left = s.db.all('step_counts').map((c) => `${c.day} ${name(c.source_id)}`);
  assert.deepEqual(left.sort(), ['2026-12-14 shealth', '2026-12-15 fit', '2026-12-15 other', '2026-12-15 watch'], 'the other day, the other platform and the other phone’s watch keep theirs');
  // A count another phone rewrote since is not the one this phone wrote: it stays.
  await s.imp([{ kind: 'steps', origin: FIT, day: '2026-12-15', steps: 8200 }]);
  assert.equal((await s.imp([], [{ kind: 'steps', day: '2026-12-15', gone: [{ origin: FIT, steps: 8000 }] }])).deleted, 0);
  assert.equal((await s.imp([], [{ kind: 'steps', day: '2026-12-15', gone: [{ origin: FIT, steps: 8200 }] }])).deleted, 1);
});

test('cycle markers import only while the user keeps them, one per day and source', async () => {
  const s = store();
  const flow = (ext: string, day: string, f: 'light' | 'heavy') => ({ kind: 'cycle', externalId: ext, origin: FIT, day, flow: f }) as ImportRecord;
  assert.equal((await s.imp([flow('m1', '2026-12-10', 'light')])).skipped, 1);
  assert.equal(s.db.all('cycle_markers').length, 0);
  await s.run('update_lifestyle_settings', { cycleMarkersEnabled: true });
  await s.imp([flow('m1', '2026-12-10', 'light')]);
  await s.imp([flow('m2', '2026-12-10', 'heavy')]);
  assert.deepEqual(s.db.all('cycle_markers').map((m) => m.flow_id), ['heavy'], 'a second record that day replaces the first');
});

test('the same input rules as a manual entry: a record outside them is named, and the command refuses it', async () => {
  const now = '2026-12-15T08:00:00.000Z';
  assert.match(importProblem(weight('w', 12), now)!, /massKg/);
  assert.equal(importProblem(weight('w', 80), now), null);
  assert.equal(importProblem(weight('w', 80, '2026-12-16T09:00:00+05:30'), now), 'It is in the future');
  assert.match(importProblem({ kind: 'body_fat', externalId: 'b', origin: SCALE, at: '2026-12-15T07:00:00Z', fraction: 0.9, method: 'scale' }, now)!, /fraction/);
  assert.match(importProblem({ kind: 'steps', origin: FIT, day: '2026-12-15', steps: 250_000 }, now)!, /steps/);
  assert.equal(importProblem(night('n', '2026-12-15T07:00:00Z', '2026-12-15T06:00:00Z'), now), 'The sleep ends before it starts');
  assert.equal(importProblem(night('n', '2026-12-13T00:00:00Z', '2026-12-15T06:00:00Z'), now), 'A sleep lasts at most 24 hours');
  assert.equal(
    importProblem(
      night('n', '2026-12-14T22:00:00Z', '2026-12-15T06:00:00Z', {
        segments: [
          { start: '2026-12-14T22:00:00Z', end: '2026-12-15T02:00:00Z', stage: 'light' },
          { start: '2026-12-15T01:00:00Z', end: '2026-12-15T06:00:00Z', stage: 'deep' },
        ],
      }),
      now,
    ),
    'Stages overlap',
  );
  assert.match(importProblem(night('n', '2026-12-14T22:00:00Z', '2026-12-15T06:00:00Z', { vitals: [{ vitalId: 'spo2_avg', value: 0.3 }] }), now)!, /spo2_avg/);
  const s = store();
  await assert.rejects(() => s.imp([weight('w', 12)]), (e: unknown) => e instanceof CommandError && e.code === 'invalid');
  await assert.rejects(() => s.run('import_health_records', { platform: 'health_connect', origins: [], records: [weight('w', 80)], deletions: [] }, AGENT), (e: unknown) => e instanceof CommandError);
});

test('Apple Health sources carry their own name', async () => {
  const s = store();
  await s.run('import_health_records', { platform: 'healthkit', origins: [{ packageName: 'com.apple.health', label: 'iPhone' }], records: [weight('h1', 80, undefined, 'com.apple.health')], deletions: [] });
  assert.equal(s.db.all('data_sources').find((d) => d.kind === 'healthkit')!.label, 'iPhone');
});

test('consents: one open per purpose and notice version; a new version replaces the old; withdrawing closes it', async () => {
  const s = store();
  const v = CONSENT_NOTICES.health_data.version;
  const a = await s.run('give_consent', { purpose: 'health_data', noticeVersion: v });
  const b = await s.run('give_consent', { purpose: 'health_data', noticeVersion: v });
  assert.equal(a.consentId, b.consentId);
  await assert.rejects(() => s.run('give_consent', { purpose: 'health_data', noticeVersion: 'old' }), (e: unknown) => e instanceof CommandError && e.code === 'invalid');
  await s.run('withdraw_consent', { purpose: 'health_data' });
  const data = () => s.db.all('consents').filter((x) => x.purpose === 'health_data');
  assert.ok(data()[0]!.withdrawn_at);
  await s.run('give_consent', { purpose: 'health_data', noticeVersion: v });
  assert.equal(data().filter((x) => x.withdrawn_at == null).length, 1);
});

test('nothing is imported without the consent to linking the health store', async () => {
  const s = store();
  await s.run('withdraw_consent', { purpose: 'health_connect' });
  await assert.rejects(() => s.imp([weight('w1', 80.2)]), (e: unknown) => e instanceof CommandError && e.code === 'forbidden');
  assert.equal(s.db.all('body_measurements').length, 0);
});
