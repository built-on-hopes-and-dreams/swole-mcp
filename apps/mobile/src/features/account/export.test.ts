import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { OWNED_TABLES, SCHEMA, exerciseSchema } from '@swole/shared';
import { catalogOf, testEngine } from '../../../test/node-sqlite';
import { lifestyleEngine } from '../../../test/lifestyle-kit';
import { addNotImported } from '../health/link';
import { ExportNotReady, csvCell, readyForExport, tableCsv, writeExport } from './export';

/** The export's files, collected in order. */
async function exportEntries(engine: Parameters<typeof writeExport>[0], photo: Parameters<typeof writeExport>[1], held: readonly string[] = [], media: Parameters<typeof writeExport>[4] = async () => null) {
  const entries: { name: string; data: Uint8Array }[] = [];
  const { missingPhotos } = await writeExport(engine, photo, { add: async (name, data) => void entries.push({ name, data }) }, held, media);
  return { entries, missingPhotos };
}

const ME = '00000000-0000-4000-8000-000000000001';
const text = (d: Uint8Array) => new TextDecoder().decode(d);

test('a CSV cell is quoted only when it must be', () => {
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(80.5), '80.5');
  assert.equal(csvCell(true), 'true');
  assert.equal(csvCell('Push day'), 'Push day');
  assert.equal(csvCell('Bench, close grip'), '"Bench, close grip"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('two\nlines'), '"two\nlines"');
  assert.equal(csvCell(' padded'), '" padded"');
});

test('the export has one CSV per table of the registry, in rank order, with the schema columns and the rows', async () => {
  const { engine } = testEngine(ME, { catalog: [catalogOf([exerciseSchema.parse({ id: 'cat-bench', name: 'Bench', metrics: ['load', 'reps'] })])] });
  engine.sql.runSync(`INSERT INTO data_sources (owner_id, id, kind, label) VALUES (?, ?, 'manual', 'Swole')`, ME, randomUUID());
  await engine.run('log_weight', { massKg: 81.5, at: '2026-12-01T08:00:00+05:30' });
  const { workoutId } = (await engine.run<{ workoutId: string }>('start_workout', { name: 'Push, heavy' })).output;
  await engine.run('add_workout_exercise', { workoutId, exerciseId: 'cat-bench' });
  const photos: string[] = [];
  const { entries, missingPhotos } = await exportEntries(engine, async (p) => (photos.push(p.storagePath), null));
  assert.deepEqual(entries.map((e) => e.name), ['README.txt', ...OWNED_TABLES.map((t) => `${t.name}.csv`), 'catalogue-foods.csv', 'this-phone/health-store-not-imported.csv', 'this-phone/health-store-imports.csv']);
  assert.equal(missingPhotos, 0);
  const csv = (name: string) => text(entries.find((e) => e.name === `${name}.csv`)!.data).split('\r\n');
  assert.equal(csv('workouts')[0], SCHEMA.workouts.columns.map((c) => c.name).join(','));
  assert.ok(csv('workouts')[1]!.includes('"Push, heavy"'));
  assert.ok(csv('body_measurements')[1]!.includes('81.5'));
  assert.equal(csv('workout_sets').filter(Boolean).length, 4, 'the header and the three default sets');
  // A table with no rows still has its header.
  assert.equal(csv('sleep_sessions').filter(Boolean).length, 1);
  assert.equal(tableCsv('step_counts', []), SCHEMA.step_counts.columns.map((c) => c.name).join(',') + '\r\n');
});

test('body photos are added by their stored file; one that cannot be had is counted', async () => {
  const { engine } = testEngine(ME);
  const ids = [randomUUID(), randomUUID()];
  for (const [i, id] of ids.entries())
    engine.sql.runSync(
      `INSERT INTO body_photos (owner_id, id, at, utc_offset_min, pose_id, storage_path, width, height, cipher, key_id) VALUES (?, ?, ?, 0, 'front', ?, 10, 10, 'aes-256-gcm', 'k1')`,
      ME,
      id,
      `2026-12-1${i}T08:00:00.000Z`,
      `${ME}/${id}.jpg`,
    );
  const { entries, missingPhotos } = await exportEntries(engine, async (p) => (p.storagePath.includes(ids[0]!) && p.keyId === 'k1' ? new Uint8Array([1, 2, 3]) : null));
  assert.deepEqual(entries.filter((e) => e.name.startsWith('body-photos/')).map((e) => [e.name, [...e.data]]), [[`body-photos/${ids[0]}.jpg`, [1, 2, 3]]]);
  assert.equal(missingPhotos, 1);
});

test("a workout's photos and videos are added by their id; one that cannot be had is counted", async () => {
  const { engine } = testEngine(ME);
  await engine.run('start_workout', { name: 'Push' });
  const workoutId = String(engine.read('workouts')[0]!.id);
  const [video, photo] = [randomUUID(), randomUUID()];
  await engine.run('add_workout_media', { mediaId: video, workoutId, kind: 'video', width: 720, height: 1280, durationMs: 9000 });
  await engine.run('add_workout_media', { mediaId: photo, workoutId, kind: 'photo', width: 1200, height: 1600 });
  const { entries, missingPhotos } = await exportEntries(engine, async () => null, [], async (m) => (m.id === video ? new Uint8Array([4, 5]) : null));
  assert.deepEqual(entries.filter((e) => e.name.startsWith('workout-media/')).map((e) => [e.name, [...e.data]]), [[`workout-media/${video}.mp4`, [4, 5]]]);
  assert.equal(missingPhotos, 1);
});

test("an export waits for nothing unsent: offline or with changes waiting, it says why and isn't made", async () => {
  const { engine } = testEngine(ME);
  await engine.run('start_workout', { name: 'Push' });
  await assert.rejects(readyForExport(engine, { run: async () => 'done', pending: () => [] }, () => []), ExportNotReady);
});

test('an export waits for photos still on the upload queue (they have no row yet), after trying to send them', async () => {
  const { engine } = testEngine(ME);
  engine.sync = async () => {};
  let tried = 0;
  const queued = [{ photoId: 'p1' }];
  await assert.rejects(readyForExport(engine, { run: async () => void tried++, pending: () => queued }, () => []), (e: unknown) => e instanceof ExportNotReady && /1 progress photo is still waiting/.test(e.message));
  assert.equal(tried, 1);
  await readyForExport(engine, { run: async () => 'done', pending: () => [] }, () => []);
});

test('a photo whose delete is held for Undo is neither waited for nor exported (row or file)', async () => {
  const { engine } = testEngine(ME);
  engine.sync = async () => {};
  // Still queued, its delete held: the export doesn't wait for it.
  await readyForExport(engine, { run: async () => 'done', pending: () => [{ photoId: 'p1' }] }, () => ['p1']);
  const ids = [randomUUID(), randomUUID()];
  for (const [i, id] of ids.entries())
    engine.sql.runSync(
      `INSERT INTO body_photos (owner_id, id, at, utc_offset_min, pose_id, storage_path, width, height, cipher, key_id) VALUES (?, ?, ?, 0, 'front', ?, 10, 10, 'aes-256-gcm', 'k1')`,
      ME,
      id,
      `2026-12-1${i}T08:00:00.000Z`,
      `${ME}/${id}.jpg`,
    );
  const asked: string[] = [];
  const { entries } = await exportEntries(engine, async (p) => (asked.push(p.id), new Uint8Array([1])), [ids[0]!]);
  assert.deepEqual(asked, [ids[1]]);
  assert.deepEqual(entries.filter((e) => e.name.startsWith('body-photos/')).map((e) => e.name), [`body-photos/${ids[1]}.jpg`]);
  const csv = text(entries.find((e) => e.name === 'body_photos.csv')!.data);
  assert.ok(!csv.includes(ids[0]!) && csv.includes(ids[1]!));
});

test('a photo that won’t open is counted as missing; the export goes on', async () => {
  const { engine } = testEngine(ME);
  const ids = [randomUUID(), randomUUID()];
  for (const [i, id] of ids.entries())
    engine.sql.runSync(
      `INSERT INTO body_photos (owner_id, id, at, utc_offset_min, pose_id, storage_path, width, height, cipher, key_id) VALUES (?, ?, ?, 0, 'front', ?, 10, 10, 'aes-256-gcm', 'k1')`,
      ME,
      id,
      `2026-12-1${i}T08:00:00.000Z`,
      `${ME}/${id}.jpg`,
    );
  const { entries, missingPhotos } = await exportEntries(engine, async (p) => {
    if (p.id === ids[0]) throw new Error('invalid tag');
    return new Uint8Array([7]);
  });
  assert.equal(missingPhotos, 1);
  assert.deepEqual(entries.filter((e) => e.name.startsWith('body-photos/')).map((e) => e.name), [`body-photos/${ids[1]}.jpg`]);
});

test('lifestyle in the export: its tables, the catalogue foods the log names with source and licence, and this phone’s health-store lists', async () => {
  const { engine } = lifestyleEngine({ now: () => new Date('2026-12-20T16:00:00.000Z') });
  await engine.run('log_food', { at: '2026-12-20T13:00:00.000+05:30', items: [{ foodId: 'f-in-roti', amount: 80 }, { quick: { label: 'Chai', values: { energy_j: 300_000 } } }] });
  await engine.run('log_sleep', { startAt: '2026-12-19T23:30:00.000+05:30', endAt: '2026-12-20T06:30:00.000+05:30' });
  addNotImported(engine, [{ seenAt: '2026-12-20T08:00:00.000Z', kind: 'weight', origin: 'com.example.scale', externalId: 'w9', when: '2026-12-20T07:00:00+05:30', reason: 'massKg: at most 400' }]);
  const { entries } = await exportEntries(engine, async () => null);
  const csv = (name: string) => text(entries.find((e) => e.name === name)!.data).split('\r\n').filter(Boolean);
  assert.equal(csv('food_entries.csv').length, 3, 'header and two entries');
  assert.equal(csv('sleep_sessions.csv').length, 2);
  assert.equal(csv('consents.csv').length, 2, 'the health-data consent is the user’s data too');
  const foods = csv('catalogue-foods.csv');
  assert.match(foods[0]!, /^food_id,revision,name,brand,basis_amount,basis_unit,source_id,source,licence,energy_j,/);
  assert.equal(foods.length, 2, 'the roti, once; the quick add names no food');
  assert.match(foods[1]!, /^f-in-roti,\d+,/);
  assert.match(foods[1]!, /Swole Indian dish set/);
  assert.deepEqual(csv('this-phone/health-store-not-imported.csv'), ['seenAt,kind,origin,externalId,when,reason', '2026-12-20T08:00:00.000Z,weight,com.example.scale,w9,2026-12-20T07:00:00+05:30,massKg: at most 400']);
  assert.match(text(entries[0]!.data), /catalogue-foods\.csv/);
});
