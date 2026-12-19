// The engine with no server (test/node-sqlite.ts testEngine): commands run, show and queue offline;
// a failed sync keeps the queue; a new mirror layout drops the mirror and its overlay but keeps the
// unsent commands; the catalogue bundle fills the device catalogue once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOGUE_ACCOUNT } from '@swole/shared';
import { testEngine } from '../../test/node-sqlite';
import { prepareCatalog } from './catalog';
import { prepareUserDb, readMeta, writeMeta } from './schema';

const ME = '00000000-0000-4000-8000-000000000001';

test('offline: a command shows at once and waits in the queue; a sync that cannot reach the server keeps it', async () => {
  const { engine } = testEngine(ME);
  let heard = 0;
  engine.subscribe(['workouts'], () => heard++);
  const r = await engine.run<{ workoutId: string }>('start_workout', { name: 'Garage' });
  assert.equal(heard, 1, 'readers of the table hear the commit');
  assert.equal(engine.read('workouts', { id: r.output.workoutId })[0]?.name, 'Garage');
  await engine.sync();
  assert.equal(engine.status().pending, 1);
  assert.match(engine.status().lastError ?? '', /^0/);
});

test('a refused command writes nothing: the handler, a CHECK or a foreign key', async () => {
  const { engine } = testEngine(ME);
  await assert.rejects(engine.run('add_workout_exercise', { workoutId: '00000000-0000-4000-8000-0000000000aa', exerciseId: 'cat-x' }), { code: 'not_found' });
  await assert.rejects(engine.run('start_workout', { name: 'x'.repeat(81) }), { code: 'invalid' });
  assert.equal(engine.status().pending, 0);
  assert.equal(engine.read('workouts').length, 0);
});

test('a new mirror layout drops the mirror and its overlay, keeps the unsent commands, and asks for a snapshot', async () => {
  const { engine, sql } = testEngine(ME);
  await engine.run('start_workout', { name: 'Kept' });
  writeMeta(sql, 'cursor', '12');
  writeMeta(sql, 'mirror_hash', 'an older build');
  prepareUserDb(sql);
  assert.equal(sql.getFirstSync<{ n: number }>('SELECT count(*) AS n FROM workouts')!.n, 0);
  assert.equal(sql.getFirstSync<{ n: number }>('SELECT count(*) AS n FROM _pending')!.n, 1);
  assert.equal(sql.getFirstSync<{ n: number }>('SELECT count(*) AS n FROM _shadow')!.n, 0);
  assert.equal(readMeta(sql, 'cursor'), null);
});

test('the device catalogue takes the bundle once and is read for the catalogue account', () => {
  const release = {
    domain: 'exercises' as const,
    rev: 3,
    since: 0,
    tables: {
      exercises: [{ owner_id: CATALOGUE_ACCOUNT, id: 'cat-test', name: 'Test lift', catalog_rev: 3 }],
      exercise_aliases: [{ owner_id: CATALOGUE_ACCOUNT, exercise_id: 'cat-test', alias: 'Tester' }],
    },
  };
  const { engine, sql } = testEngine(ME, { catalog: [release] });
  assert.equal(engine.read('exercises', { owner_id: CATALOGUE_ACCOUNT })[0]?.name, 'Test lift');
  assert.equal(engine.read('exercises').length, 0, 'the owner has no exercises of their own');
  assert.equal(prepareCatalog(sql, () => [release]).length, 0, 'prepared once');
  assert.equal(sql.getFirstSync<{ n: number }>(`SELECT count(*) AS n FROM cat.exercise_search WHERE exercise_search MATCH 'tester'`)!.n, 1);
});
