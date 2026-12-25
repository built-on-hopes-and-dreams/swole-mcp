// The health-store importer and writer on a real engine against a fake store: first read of the
// window, change tokens, expiry, own records skipped, records outside the rules listed (never blocking
// the rest), deletions, cycle markers only when on, per-user links, write-back upserts and removals.
// Plus the pure Health Connect and Apple Health mappings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { CONSENT_NOTICES, CommandError, IMPORT, type ImportKind, type ImportRecord, type WriteKind } from '@swole/shared';
import { testEngine } from '../../../test/node-sqlite';
import type { Engine } from '../../data/engine';
import { batches, importHistory, runImport } from './importer';
import { forgetLink, readLedger, readLink, readNotImported, readRuns, saveLedger, saveLink } from './link';
import { runWriteBack } from './writer';
import type { Grants, HealthStore, ReadBatch, WriteRecord } from './store';
import { HC_STAGE, bodyFatFromHc, cycleFromHc, hcTime, sleepFromHc, sleepPeriod, toHc, vitalsFrom, weightFromHc } from './hcMap';
import { bucketAverages, cycleFromHk, nightsFromHk, type HkSample } from './hkMap';

const OWNER = '00000000-0000-4000-8000-00000000ae01';
const SCALE = 'com.example.scale';
const OWN = 'com.swolemcp.app';

class FakeStore implements HealthStore {
  readonly platform = 'health_connect' as const;
  readonly label = 'Health Connect';
  readonly ownOrigin = OWN;
  grants: Grants = { read: ['weight', 'sleep', 'steps', 'cycle'], write: ['food', 'water', 'weight'], background: true, history: true };
  /** What a full read of a kind returns. */
  range: Partial<Record<ImportKind, ImportRecord[]>> = {};
  /** The next changes per kind. */
  pending: Partial<Record<ImportKind, ReadBatch & { expired?: boolean }>> = {};
  reads: string[] = [];
  written: WriteRecord[] = [];
  removed: string[] = [];
  n = 0;
  availability = async () => 'available' as const;
  backgroundSupported = async () => true;
  granted = async () => this.grants;
  request = async (want: Grants) => (this.grants = want);
  startToken = async (kind: ImportKind) => `${kind}:${++this.n}`;
  async changes(kind: ImportKind, token: string) {
    this.reads.push(`changes:${kind}:${token}`);
    const c = this.pending[kind];
    delete this.pending[kind];
    return { records: c?.records ?? [], deletions: c?.deletions ?? [], origins: c?.origins ?? [], recounted: c?.recounted, replaced: c?.replaced, token: `${kind}:${++this.n}`, expired: !!c?.expired };
  }
  async readRange(kind: ImportKind, from: Date) {
    this.reads.push(`range:${kind}:${from.getTime() === 0 ? 'all' : 'window'}`);
    return { records: this.range[kind] ?? [], deletions: [], origins: [] };
  }
  async write(_kind: WriteKind, records: readonly WriteRecord[]) {
    this.written.push(...records);
  }
  async remove(_kind: WriteKind, ids: readonly string[]) {
    this.removed.push(...ids);
  }
  openSettings() {}
}

const NOW = new Date('2026-12-15T06:30:00.000Z');
/** A run nobody stops. */
const GO = { stopped: () => false };
const weight = (ext: string, massKg: number, origin = SCALE): ImportRecord => ({ kind: 'weight', externalId: ext, origin, at: '2026-12-15T07:30:00+05:30', massKg, method: 'scale' });

async function phone(o: { consent?: boolean; link?: boolean; now?: () => Date } = {}) {
  const { engine, sql } = testEngine(OWNER, { now: o.now ?? (() => NOW) });
  sql.runSync(`INSERT INTO main.data_sources (owner_id, id, kind, package_name, label, seq, version) VALUES (?, ?, 'manual', NULL, 'Entered by hand', 1, 1)`, OWNER, randomUUID());
  // The settings row the account is made with (the first sync brings it).
  sql.runSync(`INSERT INTO main.lifestyle_settings (owner_id, hide_numbers, rate_window_days, cycle_markers_enabled, workout_makes_training_day, reference_set, seq, version) VALUES (?, 0, 14, 0, 0, 'icmr_nin_2020', 1, 1)`, OWNER);
  await engine.run('give_consent', { purpose: 'health_data', noticeVersion: CONSENT_NOTICES.health_data.version });
  if (o.consent !== false) await engine.run('give_consent', { purpose: 'health_connect', noticeVersion: CONSENT_NOTICES.health_connect.version });
  if (o.link !== false) saveLink(engine, { platform: 'health_connect', linkedAt: NOW.toISOString(), tokens: {}, writes: [], historyReadAt: null, lastRunAt: null, lastError: null });
  const n = (t: string) => sql.getFirstSync<{ n: number }>(`SELECT count(*) AS n FROM main."${t}"`)!.n;
  return { engine, sql, n };
}

test('nothing comes in unlinked or without the consent in force', async () => {
  const store = new FakeStore();
  store.range.weight = [weight('w1', 80)];
  assert.equal(await runImport((await phone({ link: false })).engine, store, GO), null);
  assert.equal(await runImport((await phone({ consent: false })).engine, store, GO), null);
  assert.deepEqual(store.reads, []);
});

test('first run reads the window, imports through the command, skips our own records and lists the ones outside the rules', async () => {
  const { engine, n } = await phone();
  const store = new FakeStore();
  store.range.weight = [weight('w1', 80.2), weight('w-own', 81, OWN), weight('w-bad', 12)];
  store.range.steps = [{ kind: 'steps', origin: SCALE, day: '2026-12-15', steps: 4000 }];
  const sum = await runImport(engine, store, GO);
  assert.deepEqual(sum, { inserted: 2, updated: 0, deleted: 0, notImported: 1 });
  assert.equal(n('body_measurements'), 1);
  assert.equal(n('step_counts'), 1);
  assert.ok(store.reads.includes('range:weight:window') && store.reads.includes('range:sleep:window'));
  assert.ok(!store.reads.some((r) => r.includes('cycle')), 'cycle markers are off');
  const [bad] = readNotImported(engine);
  assert.equal(bad!.externalId, 'w-bad');
  assert.match(bad!.reason, /massKg/);
  const link = readLink(engine)!;
  assert.ok(link.tokens.weight && link.tokens.steps, 'a token per kind once its records are in');
  assert.equal(readRuns(engine)[0]!.inserted, 2);
  // The import is a queued command like any other change.
  assert.ok(engine.status().pending >= 2);
});

test('later runs read changes since the token; a deletion at the source deletes here; an expired token re-reads the window', async () => {
  const { engine, n } = await phone();
  const store = new FakeStore();
  store.range.weight = [weight('w1', 80.2)];
  await runImport(engine, store, GO);
  store.reads = [];
  store.pending.weight = { records: [weight('w2', 80.4)], deletions: [], origins: [] };
  await runImport(engine, store, GO);
  assert.ok(store.reads.some((r) => r.startsWith('changes:weight:')));
  assert.equal(n('body_measurements'), 2);
  store.pending.weight = { records: [], deletions: ['w1'], origins: [] };
  assert.equal((await runImport(engine, store, GO))!.deleted, 1);
  assert.equal(n('body_measurements'), 1);
  store.reads = [];
  store.pending.weight = { records: [], deletions: [], origins: [], expired: true };
  store.range.weight = [weight('w2', 80.4), weight('w3', 79.9)];
  await runImport(engine, store, GO);
  assert.ok(store.reads.includes('range:weight:window'), 'expired: the window again');
  assert.equal(n('body_measurements'), 2);
});

test('a record the command refuses is listed alone: the rest of its group comes in, and the deletions at the source still apply', async () => {
  const { engine, n } = await phone();
  const store = new FakeStore();
  store.range.weight = [weight('w1', 80.2)];
  await runImport(engine, store, GO);
  // A rule only the command knows refuses one record (the pre-check passes it).
  const run = engine.run.bind(engine);
  engine.run = (async (name: string, input: { records?: { externalId?: string }[] }) => {
    if (name === 'import_health_records' && input.records?.some((r) => r.externalId === 'w-refused')) throw new CommandError('invalid', 'refused by the command');
    return run(name as never, input as never);
  }) as typeof engine.run;
  store.pending.weight = { records: [weight('w2', 80.4), weight('w-refused', 80.5), weight('w3', 80.6)], deletions: ['w1'], origins: [] };
  const sum = await runImport(engine, store, GO);
  assert.deepEqual(sum, { inserted: 2, updated: 0, deleted: 1, notImported: 1 });
  assert.equal(n('body_measurements'), 2);
  assert.deepEqual(readNotImported(engine).map((r) => [r.externalId, r.reason]), [['w-refused', 'refused by the command']]);
});

test('steps: an app whose count of a recounted day is gone at the source loses that day here; days outside the recount keep theirs', async () => {
  const { engine, sql, n } = await phone();
  const store = new FakeStore();
  const FIT = 'com.google.android.apps.fitness';
  store.range.steps = [
    { kind: 'steps', origin: SCALE, day: '2026-12-13', steps: 3000 },
    { kind: 'steps', origin: SCALE, day: '2026-12-14', steps: 4000 },
    { kind: 'steps', origin: FIT, day: '2026-12-14', steps: 5000 },
  ];
  await runImport(engine, store, GO);
  assert.equal(n('step_counts'), 3);
  // The scale's steps of the 14th were deleted in Health Connect: the 14th and 15th are counted again.
  store.pending.steps = { records: [{ kind: 'steps', origin: FIT, day: '2026-12-14', steps: 5000 }], deletions: [], origins: [], recounted: { from: '2026-12-14', to: '2026-12-15' } };
  assert.equal((await runImport(engine, store, GO))!.deleted, 1);
  const left = sql.getAllSync<{ day: string; package_name: string }>(`SELECT c.day, s.package_name FROM main.step_counts c JOIN main.data_sources s ON s.id = c.source_id ORDER BY c.day, s.package_name`);
  assert.deepEqual(left.map((r) => `${r.day} ${r.package_name}`), [`2026-12-13 ${SCALE}`, `2026-12-14 ${FIT}`]);
});

test('steps: a recount never removes a count this phone did not import (another phone on the platform wrote it)', async () => {
  const { engine, sql, n } = await phone();
  const store = new FakeStore();
  const FIT = 'com.google.android.apps.fitness';
  const WATCH = 'com.example.watch';
  store.range.steps = [{ kind: 'steps', origin: FIT, day: '2026-12-14', steps: 5000 }];
  await runImport(engine, store, GO);
  // Another phone's import of a watch's count of the 14th arrives with a sync (its own Health Connect).
  const watch = randomUUID();
  sql.runSync(`INSERT INTO main.data_sources (owner_id, id, kind, package_name, label, seq, version) VALUES (?, ?, 'health_connect', ?, 'Watch', 2, 1)`, OWNER, watch, WATCH);
  sql.runSync(`INSERT INTO main.step_counts (owner_id, day, source_id, steps, seq, version) VALUES (?, '2026-12-14', ?, 7000, 3, 1)`, OWNER, watch);
  assert.equal(n('step_counts'), 2);
  // This phone's store recounts the 14th: Fit only. The watch was never on this phone.
  store.pending.steps = { records: [{ kind: 'steps', origin: FIT, day: '2026-12-14', steps: 5000 }], deletions: [], origins: [], recounted: { from: '2026-12-14', to: '2026-12-15' } };
  assert.equal((await runImport(engine, store, GO))!.deleted, 0);
  assert.equal(n('step_counts'), 2, 'the other phone’s count stays');
  // Fit's count goes from this phone's store: only that one leaves.
  store.pending.steps = { records: [], deletions: [], origins: [], recounted: { from: '2026-12-14', to: '2026-12-15' } };
  assert.equal((await runImport(engine, store, GO))!.deleted, 1);
  assert.deepEqual(sql.getAllSync<{ source_id: string }>(`SELECT source_id FROM main.step_counts`).map((r) => r.source_id), [watch]);
});

test('a run stopped part-way (sign-out) sends nothing more, and a kind cut short is read again next time', async () => {
  const { engine, n } = await phone();
  const store = new FakeStore();
  store.range.weight = [weight('w1', 80), weight('w2', 81)];
  store.range.steps = [{ kind: 'steps', origin: SCALE, day: '2026-12-14', steps: 4000 }];
  let calls = 0;
  const run = engine.run.bind(engine);
  engine.run = (async (name: string, input: unknown, o?: object) => {
    if (name === 'import_health_records') calls++;
    return run(name, input, o);
  }) as typeof engine.run;
  // Signed out as soon as the first call went.
  const sum = await runImport(engine, store, { stopped: () => calls >= 1 });
  assert.equal(calls, 1, 'one call, then nothing');
  assert.equal(n('step_counts'), 0, 'the next kind never started');
  assert.equal(readLink(engine)!.tokens.steps, undefined, 'its token never moved');
  assert.ok(sum);
  // A run that shares a going one stops with its caller too.
  calls = 0;
  let out = false;
  const first = runImport(engine, store, GO);
  const second = runImport(engine, store, { stopped: () => out });
  out = true;
  await Promise.all([first, second]);
  assert.equal(calls, 0, 'the second caller signed out before the first call');
});

test('a stages-only Apple Health night rebuilt under another id (an earlier stage arrived) replaces its old row', async () => {
  const { engine, sql, n } = await phone();
  const store = new FakeStore();
  const night = (id: string, startAt: string): ImportRecord => ({ kind: 'sleep', externalId: id, origin: SCALE, startAt, endAt: '2026-12-15T06:00:00.000+05:30', segments: [], vitals: [] });
  store.range.sleep = [night('a', '2026-12-14T23:30:00.000+05:30')];
  await runImport(engine, store, GO);
  assert.equal(n('sleep_sessions'), 1);
  // The watch's first stage came late: the night now starts with it and is keyed by it; 'a' is inside.
  store.pending.sleep = { records: [night('z', '2026-12-14T23:00:00.000+05:30')], deletions: [], origins: [], replaced: ['a', 'never-imported'] };
  const sum = await runImport(engine, store, GO);
  assert.equal(sum!.deleted, 1);
  assert.deepEqual(sql.getAllSync<{ external_id: string }>(`SELECT external_id FROM main.sleep_sessions`).map((r) => r.external_id), ['z']);
});

test('cycle markers are read only while the user keeps them', async () => {
  const { engine, n } = await phone();
  await engine.run('update_lifestyle_settings', { cycleMarkersEnabled: true });
  const store = new FakeStore();
  store.range.cycle = [{ kind: 'cycle', externalId: 'm1', origin: SCALE, day: '2026-12-14', flow: 'light' }];
  await runImport(engine, store, GO);
  assert.equal(n('cycle_markers'), 1);
});

test('records go a few at a time: at most IMPORT.batchRecords, a night alone', () => {
  const ws = Array.from({ length: IMPORT.batchRecords + 3 }, (_, i) => weight(`w${i}`, 80));
  const night: ImportRecord = { kind: 'sleep', externalId: 'n', origin: SCALE, startAt: '2026-12-14T23:00:00+05:30', endAt: '2026-12-15T06:00:00+05:30', segments: [], vitals: [] };
  const groups = batches([...ws.slice(0, 2), night, ...ws.slice(2)]);
  assert.deepEqual(groups.map((g) => g.length), [1, IMPORT.batchRecords, 3]);
  assert.equal(groups[0]![0]!.kind, 'sleep');
});

test('older history is read once, when asked, before the first window', async () => {
  const { engine, n } = await phone();
  const store = new FakeStore();
  store.range.weight = [weight('old', 85)];
  await importHistory(engine, store);
  assert.ok(store.reads.includes('range:weight:all'));
  assert.equal(n('body_measurements'), 1);
  assert.ok(readLink(engine)!.historyReadAt);
});

test('another account on the phone starts unlinked: the link lives in the user’s own database', async () => {
  const a = await phone();
  const b = testEngine('00000000-0000-4000-8000-00000000ae02', { now: () => NOW }).engine;
  assert.ok(readLink(a.engine));
  assert.equal(readLink(b), null);
  forgetLink(a.engine);
  assert.equal(readLink(a.engine), null);
});

async function writer(engine: Engine, kinds: WriteKind[]) {
  saveLink(engine, { ...readLink(engine)!, writes: kinds });
}

test('write-back: food, water and manual weigh-ins go once, again when changed, and leave when deleted anywhere; imported rows never go back', async () => {
  const { engine } = await phone();
  const store = new FakeStore();
  store.range.weight = [weight('w1', 80.2)];
  await runImport(engine, store, GO);
  await writer(engine, ['food', 'water', 'weight']);
  await engine.run('log_food', { at: '2026-12-15T08:00:00+05:30', items: [{ quick: { label: 'Chai', values: { energy_j: 300_000, protein_g: 3 } } }] });
  await engine.run('log_water', { at: '2026-12-15T09:00:00+05:30', volumeM3: 0.00025 });
  const w = (await engine.run<{ weighIn: { id: string } }>('log_weight', { at: '2026-12-15T07:45:00+05:30', massKg: 80.3 })).output;
  assert.deepEqual(await runWriteBack(engine, store, () => false), { written: 3, removed: 0 });
  assert.deepEqual(store.written.map((r) => r.kind).sort(), ['food', 'water', 'weight'], 'the imported weigh-in is not written back');
  const food = store.written.find((r) => r.kind === 'food') as Extract<WriteRecord, { kind: 'food' }>;
  assert.equal(food.values.energy_j, 300_000);
  assert.deepEqual(await runWriteBack(engine, store, () => false), { written: 0, removed: 0 }, 'nothing changed');
  await engine.run('update_measurement', { readingId: w.weighIn.id, value: 80.1 });
  assert.equal((await runWriteBack(engine, store, () => false)).written, 1);
  await engine.run('delete_measurement', { readingId: w.weighIn.id });
  assert.deepEqual(await runWriteBack(engine, store, () => false), { written: 0, removed: 1 });
  assert.deepEqual(store.removed, [w.weighIn.id]);
  assert.equal(Object.keys(readLedger(engine).weight ?? {}).length, 0);
});

test('write-back writes nothing for a kind the store did not allow', async () => {
  const { engine } = await phone();
  const store = new FakeStore();
  store.grants = { ...store.grants, write: [] };
  await writer(engine, ['water']);
  await engine.run('log_water', { at: '2026-12-15T09:00:00+05:30', volumeM3: 0.00025 });
  assert.deepEqual(await runWriteBack(engine, store, () => false), { written: 0, removed: 0 });
});

test('write-back writes nothing once a consent is withdrawn (the notice: reads and writes nothing more)', async () => {
  for (const purpose of ['health_data', 'health_connect'] as const) {
    const { engine } = await phone();
    const store = new FakeStore();
    await writer(engine, ['water']);
    await engine.run('log_water', { at: '2026-12-15T09:00:00+05:30', volumeM3: 0.00025 });
    await engine.run('withdraw_consent', { purpose });
    assert.deepEqual(await runWriteBack(engine, store, () => false), { written: 0, removed: 0 }, purpose);
    assert.deepEqual(store.written, [], purpose);
  }
});

test('write-back versions only grow: after the phone forgets what it wrote (app data cleared), a change still outranks the stored record', async () => {
  let now = NOW.getTime();
  const { engine } = await phone({ now: () => new Date(now) });
  const store = new FakeStore();
  await writer(engine, ['weight']);
  const w = (await engine.run<{ weighIn: { id: string } }>('log_weight', { at: '2026-12-15T07:45:00+05:30', massKg: 80.3 })).output;
  await runWriteBack(engine, store, () => false);
  await engine.run('update_measurement', { readingId: w.weighIn.id, value: 80.1 });
  await runWriteBack(engine, store, () => false);
  const [first, second] = store.written.map((r) => r.version);
  assert.ok(second! > first!);
  // The ledger is phone-only: a reinstall starts without it.
  saveLedger(engine, {});
  now += 60_000;
  await engine.run('update_measurement', { readingId: w.weighIn.id, value: 80 });
  await runWriteBack(engine, store, () => false);
  assert.ok(store.written.at(-1)!.version > second!, 'the store keeps the higher version, so a lower one would be ignored');
});

// ── Health Connect mapping ─────────────────────────────────────────────────────

test('Health Connect: times at the record’s own offset, body fat as a fraction, stages to ours, vitals from samples', () => {
  assert.equal(hcTime('2026-12-15T02:00:00Z', { totalSeconds: 19800 }), '2026-12-15T07:30:00.000+05:30');
  const w = weightFromHc({ time: '2026-12-15T02:00:00Z', zoneOffset: { totalSeconds: 19800 }, weight: { inKilograms: 80.2 }, metadata: { id: 'x', dataOrigin: SCALE, recordingMethod: 3 } });
  assert.deepEqual([w.kind, (w as { method: string }).method], ['weight', 'manual']);
  assert.equal((bodyFatFromHc({ time: '2026-12-15T02:00:00Z', percentage: 18.5, metadata: { id: 'b' } }) as { fraction: number }).fraction, 0.185);
  assert.deepEqual([HC_STAGE[0], HC_STAGE[1], HC_STAGE[2], HC_STAGE[3], HC_STAGE[4], HC_STAGE[5], HC_STAGE[6]], ['asleep', 'awake', 'asleep', 'out_of_bed', 'light', 'deep', 'rem']);
  const session = {
    startTime: '2026-12-14T17:30:00Z',
    endTime: '2026-12-15T01:30:00Z',
    startZoneOffset: { totalSeconds: 19800 },
    endZoneOffset: { totalSeconds: 19800 },
    stages: [
      { startTime: '2026-12-14T17:30:00Z', endTime: '2026-12-14T17:50:00Z', stage: 1 },
      { startTime: '2026-12-14T17:50:00Z', endTime: '2026-12-15T01:10:00Z', stage: 4 },
      { startTime: '2026-12-15T01:10:00Z', endTime: '2026-12-15T01:30:00Z', stage: 1 },
    ],
    metadata: { id: 's1', dataOrigin: 'com.fitbit' },
  };
  const s = sleepFromHc(session, []) as Extract<ImportRecord, { kind: 'sleep' }>;
  assert.equal(s.endAt, '2026-12-15T07:00:00.000+05:30');
  assert.deepEqual(s.segments.map((g) => g.stage), ['awake', 'light', 'awake']);
  assert.deepEqual(sleepPeriod(session).map((d) => d.toISOString()), ['2026-12-14T17:50:00.000Z', '2026-12-15T01:10:00.000Z'], 'first to last sleep stage');
  assert.deepEqual(cycleFromHc({ time: '2026-12-14T20:00:00Z', zoneOffset: { totalSeconds: 19800 }, flow: 3, metadata: { id: 'm' } }), { kind: 'cycle', externalId: 'm', origin: '', day: '2026-12-15', flow: 'heavy' });
  assert.deepEqual(vitalsFrom({ hrBuckets: [0, 52, 48, 55], hrv: [60, 70], respiratory: [], spo2Percent: [96, 94], skinDeltaC: [] }), [
    { vitalId: 'min_hr_5m', value: 48 },
    { vitalId: 'hrv_rmssd', value: 65 },
    { vitalId: 'spo2_avg', value: 0.95 },
    { vitalId: 'spo2_min', value: 0.94 },
  ]);
});

test('Health Connect writes: our id and version as the client record, energy in kcal, nutrient masses in grams, a moment as a short interval', () => {
  const r = toHc({ kind: 'food', id: 'e1', version: 7, at: '2026-12-15T08:00:00+05:30', name: 'Chai', values: { energy_j: 418_400, protein_g: 3, iron_mg: 2, water_g: 100 } }, 60_000);
  assert.deepEqual(r.metadata, { clientRecordId: 'e1', clientRecordVersion: 7 });
  assert.deepEqual(r.energy, { value: 100, unit: 'kilocalories' });
  assert.deepEqual(r.iron, { value: 0.002, unit: 'grams' });
  assert.equal(r.startTime, '2026-12-15T02:30:00.000Z');
  assert.equal(r.endTime, '2026-12-15T02:31:00.000Z');
  assert.equal('water' in r, false, 'no Health Connect field for food water');
  assert.deepEqual(toHc({ kind: 'water', id: 'w', version: 1, at: '2026-12-15T08:00:00Z', volumeM3: 0.00025 }, 60_000).volume, { value: 0.25, unit: 'liters' });
});

test('Health Connect writes keep the row’s own offset as the zone offsets (others show the record at the time it was entered)', () => {
  const food = toHc({ kind: 'food', id: 'e1', version: 1, at: '2026-12-15T08:00:00+05:30', name: 'Chai', values: {} }, 60_000);
  assert.deepEqual([food.startZoneOffset, food.endZoneOffset], [{ id: '+05:30', totalSeconds: 19_800 }, { id: '+05:30', totalSeconds: 19_800 }]);
  const weightRec = toHc({ kind: 'weight', id: 'w', version: 1, at: '2026-12-15T07:45:00-03:30', massKg: 80 }, 60_000);
  assert.deepEqual(weightRec.zoneOffset, { id: '-03:30', totalSeconds: -12_600 });
  assert.equal(weightRec.time, '2026-12-15T11:15:00.000Z');
  // A night that crosses a clock change ends at its own offset.
  const night = toHc({ kind: 'sleep', id: 's', version: 1, startAt: '2026-10-24T23:00:00+01:00', endAt: '2026-10-25T07:00:00+00:00', segments: [] }, 60_000);
  assert.deepEqual([night.startZoneOffset, night.endZoneOffset], [{ id: '+01:00', totalSeconds: 3600 }, { id: 'Z', totalSeconds: 0 }]);
});

test('the Health Connect library reads those zone offsets when it writes (patches/react-native-health-connect+5.2.0.patch)', () => {
  const root = join(dirname(createRequire(import.meta.url).resolve('react-native-health-connect/package.json')), 'android/src/main/java/dev/matinzd/healthconnect/records');
  const reads = (file: string, ...keys: string[]) => {
    const src = readFileSync(join(root, file), 'utf8');
    for (const k of keys) assert.ok(src.includes(`${k} = map.getZoneOffset("${k}")`), `${file} ${k}`);
  };
  reads('ReactNutritionRecord.kt', 'startZoneOffset', 'endZoneOffset');
  reads('ReactHydrationRecord.kt', 'startZoneOffset', 'endZoneOffset');
  reads('ReactWeightRecord.kt', 'zoneOffset');
  reads('ReactSleepSessionRecord.kt', 'startZoneOffset', 'endZoneOffset');
});

// ── Apple Health mapping ───────────────────────────────────────────────────────

const hk = (uuid: string, value: number, start: string, end: string, src = 'com.apple.health'): HkSample & { value: number } => ({
  uuid,
  value,
  startDate: new Date(start),
  endDate: new Date(end),
  sourceRevision: { source: { bundleIdentifier: src, name: src === 'com.apple.health' ? 'Apple Watch' : 'Other' } },
});

test('Apple Health: an in-bed sample with the stages inside is one night; stages without one make a night per unbroken run; sources stay apart', () => {
  const nights = nightsFromHk([
    hk('bed', 0, '2026-12-14T17:00:00Z', '2026-12-15T01:00:00Z'),
    hk('a', 3, '2026-12-14T17:20:00Z', '2026-12-14T21:00:00Z'),
    hk('b', 4, '2026-12-14T21:00:00Z', '2026-12-14T22:00:00Z'),
    hk('c', 5, '2026-12-14T22:00:00Z', '2026-12-15T00:50:00Z'),
    hk('nap1', 1, '2026-12-15T08:00:00Z', '2026-12-15T08:20:00Z'),
    hk('nap2', 2, '2026-12-15T08:20:00Z', '2026-12-15T08:25:00Z'),
    hk('other', 1, '2026-12-14T18:00:00Z', '2026-12-15T00:00:00Z', 'com.other'),
  ]);
  assert.deepEqual(nights.map((n) => [n.externalId, n.stages.length]).sort(), [['bed', 3], ['nap1', 2], ['other', 1]]);
  assert.equal(nights.find((n) => n.externalId === 'bed')!.stages[0]!.stage, 'light', 'core sleep is light sleep');
  assert.deepEqual(nights.find((n) => n.externalId === 'bed')!.replaces, ['a', 'b', 'c'], 'a night may have been imported under any of its other samples');
  assert.deepEqual(nights.find((n) => n.externalId === 'nap1')!.replaces, ['nap2']);
  assert.equal(cycleFromHk({ ...hk('m', 5, '2026-12-14T10:00:00Z', '2026-12-14T10:00:00Z') }), null, 'no flow marks nothing');
  assert.deepEqual(
    bucketAverages(
      [
        { at: new Date('2026-12-14T22:01:00Z'), bpm: 50 },
        { at: new Date('2026-12-14T22:03:00Z'), bpm: 54 },
        { at: new Date('2026-12-14T22:06:00Z'), bpm: 47 },
      ],
      new Date('2026-12-14T22:00:00Z'),
      new Date('2026-12-15T06:00:00Z'),
    ),
    [52, 47],
  );
});
