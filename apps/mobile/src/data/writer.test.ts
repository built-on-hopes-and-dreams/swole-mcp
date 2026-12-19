// The writer's FK-graph walk is the phone's only one (ADR 0047, review round 1): down to the rows that
// refer to a row (cascades, parking) and up to the row a row belongs to (what an answer notice names).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parentFkOf, referencedKey, referrersOf } from './writer';

const SRC = fileURLToPath(new URL('..', import.meta.url));
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));

test('only the writer reads the generated FK graph', () => {
  const readers = sources(SRC).filter((f) => !f.endsWith('mirror.gen.ts') && /\bFK_GRAPH\b/.test(readFileSync(f, 'utf8')));
  assert.deepEqual(readers.map((f) => relative(SRC, f).replaceAll('\\', '/')), ['data/writer.ts']);
});

test('the walk goes both ways: a set belongs to its workout exercise, which is among the rows referring to it', () => {
  const up = parentFkOf('workout_sets')!;
  assert.equal(up.refTable, 'workout_exercises');
  assert.ok(referrersOf('workout_exercises').includes(up));
  const key = referencedKey(up, { owner_id: 'o', id: 's1', workout_id: 'w1', workout_exercise_id: 'we1' });
  assert.equal(key.id, 'we1');
  assert.equal(parentFkOf('workouts'), null, 'a root belongs to nothing');
});
