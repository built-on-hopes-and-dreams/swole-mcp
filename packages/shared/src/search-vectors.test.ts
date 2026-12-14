import assert from 'node:assert/strict';
import { test } from 'node:test';

declare function atob(data: string): string;
import { exerciseSchema } from './exercises.ts';
import {
  AGREEMENT_PROBES,
  EMBEDDING_MODEL,
  cosine,
  disagreeingProbes,
  exerciseSearchText,
  packVector,
  staleVectorRows,
  textHash,
  unpackVector,
  type VectorPack,
} from './search-vectors.ts';

const dims = EMBEDDING_MODEL.dims;
const rand = (seed: number) => {
  let s = seed;
  return Array.from({ length: dims }, () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1);
};
const bench = exerciseSchema.parse({
  id: 'bench',
  name: 'Bench Press',
  aliases: ['flat bench', ' '],
  muscles: [
    { slug: 'triceps', share: 0.3 },
    { slug: 'chest', share: 0.7 },
  ],
  equipment: ['barbell', 'bench'],
  categories: ['strength'],
  movementPattern: 'horizontal-press',
  metrics: ['load', 'reps'],
  description: 'Lower the bar to your chest.',
});

test('search text is name first, muscles by share, labels not ids', () => {
  const text = exerciseSearchText(bench);
  assert.match(text, /^Bench Press\. flat bench\. Movement: Horizontal press\. Muscles: Chest, Triceps\. Equipment: Barbell, Bench\. Category: Strength\. Lower the bar/);
  assert.ok(exerciseSearchText({ ...bench, description: 'x'.repeat(5000) }).length <= 1200);
});

test('text hash is stable and changes with the text', () => {
  assert.equal(textHash('db chest'), textHash('db chest'));
  assert.notEqual(textHash('db chest'), textHash('db chests'));
  assert.match(textHash(''), /^[0-9a-f]{8}$/);
});

test('int8 packing keeps a vector within 0.999 cosine and 384 bytes', () => {
  const v = rand(7);
  const p = packVector(v);
  assert.equal(atob(p.data).length, dims);
  assert.ok(cosine(v, unpackVector(p, dims)) > 0.999);
  assert.throws(() => unpackVector(p, dims + 1));
});

test('a changed or missing row is stale; a matching one is not', () => {
  const pack: VectorPack = { model: EMBEDDING_MODEL.id, dims, version: 1, rows: { bench: { ...packVector(rand(1)), textHash: textHash(exerciseSearchText(bench)) } }, probes: [] };
  const other = { ...bench, id: 'other' };
  assert.deepEqual(staleVectorRows(pack, [bench, other]), ['other']);
  assert.deepEqual(staleVectorRows(pack, [{ ...bench, name: 'Flat Bench Press' }]), ['bench']);
});

test('probes agree only when the phone gives the same vectors', () => {
  const vecs = new Map<string, number[]>(AGREEMENT_PROBES.map((t, i) => [t, rand(100 + i)]));
  const pack: VectorPack = { model: EMBEDDING_MODEL.id, dims, version: 1, rows: {}, probes: AGREEMENT_PROBES.map((text) => ({ text, vector: packVector(vecs.get(text)!) })) };
  assert.deepEqual(disagreeingProbes(pack, (t) => vecs.get(t)!), []);
  assert.deepEqual(disagreeingProbes(pack, (t) => (t === 'db chest' ? rand(999) : vecs.get(t)!)), ['db chest']);
});
